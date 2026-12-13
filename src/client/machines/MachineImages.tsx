/**
 * A machine's cached Sandbox images (docs/specs/sandbox-images.md §5.1.3,
 * Stage 1 only, not on the macOS host machine): the Images tab on its page (a disk
 * bar, the stored images as cards with Remove on unused ones, and this
 * computer's Docker images with Copy) and the
 * Free space dialog (one checkbox per image, the unused ones preselected),
 * which New Sandbox and a create that failed for lack of space open on top of
 * themselves. Both read `GET /api/machines/<name>/sandbox-images` and remove
 * through `prune-images`; Docker's own copies are never touched.
 */
import { PageSearch } from '../ui/PageSearch.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import { Button, Checkbox, MenuItemButton, IconCopyOutlineRegular, IconDownloadOutlineRegular, IconPlusOutlineRegular, IconRefreshOutlineRegular, IconTrashOutlineRegular, Input, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import clsx from 'clsx'
import { Card, Meter, MoreMenu, Refusal, Section, usePressGuard, touchField } from '../ui/index.tsx'
import { DialogFrame } from '../ui/DialogFrame.tsx'
import { useMachinesContext, type Translate } from './context.tsx'
import { SandboxGlyph } from './icons.tsx'
import { onMac, useImageName, useRestartWorker, useSandboxImages } from './ImageMenu.tsx'
import { MachineEmpty, MachineError, MachineSkeleton, SkeletonBlock } from './states.tsx'
import { agoWords, badgeHue, dockerRows, freeSpaceRows, freesWords, imageLabel, imagesFooter, imagesStatus, loadWords, reasonWords, removable, type ImageLabel } from './images.ts'
import { useDiskLevel } from './SpaceViews.tsx'
import { NewSandboxDialog } from './Sandboxes.tsx'
import { bytes, type DockerImage, type MachineInfo, type PruneAnswer, type ReadyImage, type SandboxImagesView } from './model.ts'
import { dismissMachineJob, machineJobPercent, machineStopBlocked, startMachineJob, stopMachineJob, useMachineJobs, type MachineJob } from './machine-jobs.ts'
import { ProgressBar } from '../ui/ProgressBar.tsx'
import { StopIcon } from '../storage/StopIcon.tsx'
import type { Query } from '../ui/use-query.ts'
import css from './machines.module.css'
import { machineCallWords, shortDigests } from './notices.ts'
import { CallProgress } from '../ui/CallProgress.tsx'
import { callAt, useHostCall, type HostCallState } from '../ui/host-call.ts'

type MachineRef = Pick<MachineInfo, 'name' | 'state'> & { platform?: string }

/** A prune a Stop cut short, in words: what went and what was not tried; null when it ran to its end. */
const stoppedWords = (t: Translate, a: PruneAnswer): string | null => (a.stopped ? t('pruneStopped', { removed: String(a.removed.length), untried: String(a.untried?.length ?? 0) }) : null)

/** A prune's bar, step and Stop (§3B): images done of images chosen; Stop between images, and while one alone waits its turn. */
function PruneProgress({ hc, machine }: { hc: HostCallState, machine: string }): ReactNode {
  const { t, api } = useMachinesContext()
  const at = callAt(hc.call)
  return <CallProgress api={api} call={hc} step={at ? t('callRemovingImages', { at: String(at.at), of: String(at.of) }) : t('callRemovingImage')} words={machineCallWords(t, t('callStopPrune', { machine }), 'callCantStopOne')} />
}

/** Whether LayerFS refused an image because a Sandbox here uses it. */
export const refusedInUse = (r: PruneAnswer['refused'][number]): boolean => r.code === 'InUse' || /used by a sandbox/i.test(r.message)

/**
 * LayerFS's refusals of single images, as lines under the list: the word per
 * image, why as its tip (in use by a Sandbox here, or LayerFS's words with the
 * digests cut, never a full sha256), and Open Sandboxes as the one action while
 * a Sandbox holds one (UI pass 3 F13). `onLeave` closes a dialog before it goes.
 */
function Refused({ refused, names, machine, onLeave }: { refused: PruneAnswer['refused'], names: Map<string, string>, machine: string, onLeave?: () => void }): ReactNode {
  const { t, go } = useMachinesContext()
  if (!refused.length) return null
  return (
    <div role="alert" className={css.errorText}>
      {refused.map((r) => (
        <p key={r.id} data-refused={r.code} title={refusedInUse(r) ? t('pruneWhyInUse') : shortDigests(r.message)}>
          {t('pruneRefusedWord', { image: names.get(r.id) ?? r.id })}
        </p>
      ))}
      {refused.some(refusedInUse) ? <Button size="sm" variant="outline" onClick={() => { onLeave?.(); go({ kind: 'machine', name: machine, tab: 'sandboxes' }) }}>{t('inUseOpenSandboxes')}</Button> : null}
    </div>
  )
}

/**
 * The machine page's Images tab, read while it is open: a disk bar (each
 * stored image, everything else, free), the images stored on the machine as
 * cards, and the Docker images not on it yet, each with Copy (machine.load_image in
 * the background).
 */
export function ImagesTab({ m, taken = [], canCreate = false }: { m: MachineInfo, /** The machine's Sandbox names (New Sandbox suggests a free one). */ taken?: string[], canCreate?: boolean }): ReactNode {
  const images = useSandboxImages(m)
  const answer = images.data
  // New Sandbox from a stored image's row: the dialog with that image preselected
  const [creating, setCreating] = useState<string | null>(null)
  // this computer's Docker images: a dialog behind "Add from Docker", not a long list on the page
  const [adding, setAdding] = useState(false)
  if (answer && (answer.stage !== 1 || answer.mode === 'host')) return null
  return (
    <div className={css.tabStack}>
      <ImagesSection m={m} images={images} onCreate={canCreate ? setCreating : undefined} onAdd={answer?.docker ? () => setAdding(true) : undefined} />
      {adding && answer && <DockerDialog m={m} images={images} onClose={() => setAdding(false)} />}
      {creating && <NewSandboxDialog machine={m} taken={taken} image={creating} onClose={() => setCreating(null)} />}
    </div>
  )
}

/** "Add from Docker": this computer's Docker images not on the machine yet, with search and Copy (DockerSection), in a dialog. */
function DockerDialog({ m, images, onClose }: { m: MachineInfo, images: Query<SandboxImagesView>, onClose: () => void }): ReactNode {
  const { t } = useMachinesContext()
  return (
    <DialogFrame wide onClose={onClose} closeLabel={t('close')} title={t('imgAddTitle', { machine: m.name })}
      bodyClassName={css.imgAddBody}
      footer={<Button variant="outline" onClick={onClose}>{t('close')}</Button>}>
      <DockerSection m={m} images={images} bare />
    </DialogFrame>
  )
}

/** A repository's letter on its colour (the same colour every time for the same name). */
function ImageBadge({ repo, bundle = false, off = false }: { repo: string, bundle?: boolean, off?: boolean }): ReactNode {
  return <span className={css.imgBadge} data-hue={bundle ? 'bundle' : off ? 'off' : badgeHue(repo)} aria-hidden="true">{bundle ? 'L' : off ? '–' : (repo.match(/[a-z0-9]/i)?.[0] ?? '?').toUpperCase()}</span>
}

/** registry/ (quieter) repo, then one chip per tag. */
function ImageTitle({ label }: { label: ImageLabel }): ReactNode {
  return (
    <span className={css.imgTitle}>
      {label.registry && <span className={css.imgRegistry}>{label.registry}</span>}
      <span className={css.imgRepo}>{label.repo}</span>
      {label.tags.map((tag) => <span key={tag} className={css.imgTagChip}>{tag}</span>)}
    </span>
  )
}

/**
 * The image copies to `machine` (machine jobs of kind `load-image`, machine-jobs.ts),
 * keyed by image Id: the running one, else the last that stopped or failed until
 * dismissed. A done copy leaves the map (the image is then stored). `copy` admits one.
 */
function useImageLoads(machine: string): { loads: Record<string, MachineJob>, copy: (image: string) => Promise<void>, dismiss: (load: MachineJob) => void } {
  const { api } = useMachinesContext()
  const jobs = useMachineJobs(api)
  const loads: Record<string, MachineJob> = {}
  for (const j of jobs) {
    const image = typeof j.input.image === 'string' ? j.input.image : null
    if (j.kind === 'load-image' && j.name === machine && image && !loads[image] && j.outcome !== 'succeeded') loads[image] = j
  }
  return {
    loads,
    copy: async (image) => { await startMachineJob(api, 'load-image', machine, { image }) },
    dismiss: (load) => dismissMachineJob(api, load),
  }
}

/** "Build your own with `docker build -t my-image .` then Refresh", with a button that copies the command. */
function BuildHint(): ReactNode {
  const { t } = useMachinesContext()
  const [copied, setCopied] = useState(false)
  const command = 'docker build -t my-image .'
  const copyCommand = async () => {
    try { await navigator.clipboard.writeText(command); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { setCopied(false) }
  }
  return (
    <div className={css.imgHint}>
      <span className={css.imgHintText}>{t('imgBuildLead')} <code className={css.imgCode}>{command}</code> {t('imgBuildTail')}</span>
      <Button variant="ghost" size="sm" icon={<IconCopyOutlineRegular size={12} />} onClick={() => void copyCommand()}>{copied ? t('imgCommandCopied') : t('imgCopyCommand')}</Button>
    </div>
  )
}

/**
 * The Docker images not on the machine yet: search, Refresh, one row per
 * image (its badge, repository and tags, the space a copy needs, its size
 * against the largest) and Copy (one attempt; a running copy shows its bytes
 * and share, a failure its reason with Dismiss). The ones that cannot run
 * here follow, dimmed, with why. Copying needs a machine that answers now; a
 * stopped machine or an outdated worker shows the list without Copy.
 */
function DockerSection({ m, images, bare = false }: { m: MachineInfo, images: Query<SandboxImagesView>, /** Inside a dialog: no card of its own, the dialog's title stands for the section's. */ bare?: boolean }): ReactNode {
  const { t, tw, refusal } = useMachinesContext()
  const machineTitle = m.name
  const answer = images.data
  const [query, setQuery] = useState('')
  const [error, setError] = useState<unknown>(null)
  const { loads, copy, dismiss } = useImageLoads(m.name)
  const { api } = useMachinesContext()
  if (!answer?.docker) return null
  const title = t(onMac() ? 'imgDockerTitleMac' : 'imgDockerTitleHost', { machine: machineTitle })
  if (!answer.docker.available) {
    const off = <p className={css.muted}>{t(answer.docker.reason === 'not-installed' ? 'noteDockerMissing' : 'noteDockerOff', { machine: machineTitle })}</p>
    if (bare) return off
    return (
      <Card className={css.block}>
        <Section title={title} className={css.imagesSection}>{off}</Section>
      </Card>
    )
  }
  const canCopy = imagesStatus(answer, m.state) === 'fresh'
  const { usable, unusable, total } = dockerRows(answer, query)
  const largest = Math.max(1, ...answer.docker.images.map((r) => r.size))
  const start = async (id: string) => { setError(null); try { await copy(id) } catch (e) { setError(e) } }
  const row = (r: DockerImage) => {
    const load = loads[r.id]
    const running = r.usable && load && !load.ended
    const bar = running ? machineJobPercent(load) : null
    const blocked = running ? machineStopBlocked(load) : null
    const ended = load?.ended ? load : null
    return (
      <li key={r.id} className={css.imgRow} data-docker-image={r.name} data-off={!r.usable || undefined} title={[...r.refs, r.id].join('\n')}>
        <ImageBadge repo={imageLabel(r.name, r.refs).repo} off={!r.usable} />
        <span className={css.imgRowMain}>
          <ImageTitle label={imageLabel(r.name, r.refs)} />
          {running
            ? (
              <span className={css.imgRowProgress}>
                <ProgressBar className={css.imgCopyBar} percent={bar!.pct} fill={bar!.fill} muted={!!load.stopping} label={`${t('imgCopyTo', { machine: machineTitle })}: ${r.name}`} />
                <span className={css.imgRowSub}>{tw(loadWords(load))}</span>
              </span>
            )
            : (
              <span className={clsx(css.imgRowSub, ended && ended.outcome !== 'stopped' && css.errorText, r.usable && !r.fits && !load && css.imgWarn)} role={ended && ended.outcome !== 'stopped' ? 'alert' : undefined}>
                {!r.usable ? t('imgCannotRun', { reason: tw(reasonWords(r.reason)) })
                  : ended ? tw(loadWords(ended))
                    : r.fits ? t('imgNeeds', { size: bytes(r.need) }) : t('imgNoFit', { size: bytes(r.need) })}
              </span>
            )}
        </span>
        <span className={css.imgRowSize}>
          <span>{bytes(r.size)}</span>
          <span className={css.imgSizeBar} aria-hidden="true"><span style={{ width: `${Math.max(2, (r.size / largest) * 100)}%` }} /></span>
        </span>
        <span className={css.imgRowAction}>
          {running
            ? (
              <>
                <span className={css.imgPercent}>{bar!.pct == null ? '…' : `${bar!.pct} %`}</span>
                <StopIcon label={t('imgCopyStop', { image: r.name, machine: machineTitle })} blocked={blocked ? t(blocked) : null} stopping={!!load.stopping}
                  stoppingLabel={t('jobStopping')} onStop={() => stopMachineJob(api, load.id).catch(setError)} />
              </>
            )
            : r.usable && ended
              ? <Button variant="ghost" size="sm" onClick={() => dismiss(ended)}>{t('imgDismiss')}</Button>
              : r.usable && canCopy && (
                <Button variant="outline" size="sm" icon={<IconDownloadOutlineRegular size={12} />} title={t('imgCopyTo', { machine: machineTitle })}
                  aria-label={t('imgCopyTo', { machine: machineTitle }) + ': ' + r.name} onClick={() => void start(r.id)} data-copy-image={r.name}>
                  {t('imgCopy')}
                </Button>
              )}
        </span>
      </li>
    )
  }
  const tools = (
    <span className={css.imgTools}>
      {total > 6 && (
        bare
          ? <Input value={query} placeholder={t('imgSearchPlaceholder')} aria-label={t('imgSearch')} className={clsx(touchField, css.imgSearch)} onChange={(e) => setQuery(e.target.value)} autoFocus />
          : (
            <PageSearch>
              <Input value={query} placeholder={t('imgSearchPlaceholder')} aria-label={t('imgSearch')} className={clsx(touchField, css.imgSearch)} onChange={(e) => setQuery(e.target.value)} />
            </PageSearch>
          )
      )}
      <Button variant="ghost" size="sm" icon={<IconRefreshOutlineRegular size={12} />} onClick={() => images.reload()}>{t('imgRefresh')}</Button>
    </span>
  )
  const body = (
    <>
      {/* Above the list: the list scrolls, so a hint below it would sit over
          the rows it clips (their boxes extend past the scrollport). */}
      <BuildHint />
      {total === 0
          ? <MachineEmpty compact icon={<SandboxGlyph size={20} />} title={t('imgDockerEmpty', { machine: machineTitle })}
              action={<Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular size={12} />} onClick={() => images.reload()}>{t('imgRefresh')}</Button>} />
          : usable.length + unusable.length === 0
            ? <MachineEmpty compact title={t('imgNoMatch', { query })}
                action={<Button variant="outline" size="sm" onClick={() => setQuery('')}>{t('clearFilters')}</Button>} />
            : <ul className={css.imgList} aria-label={title}>{usable.map(row)}{unusable.map(row)}</ul>}
        {!canCopy && <p className={css.muted}>{t('imgCopyNeedsRunning', { machine: machineTitle })}</p>}
        {error != null && <Refusal error={error} labels={refusal} compact className={css.errorText} />}
    </>
  )
  if (bare) {
    return (
      <div className={css.imgAddInner} data-docker-images={m.name}>
        <div className={css.imgAddTools}>
          <span className={css.muted}>{t('imgAddCount', { n: String(answer.docker.images.filter((r) => r.usable).length) })}</span>
          <span className={css.columnSpacer} />
          {tools}
        </div>
        {body}
      </div>
    )
  }
  return (
    <Card className={css.block}>
      <Section title={title} count={answer.docker.images.filter((r) => r.usable).length} className={css.imagesSection} actions={tools}>
        {body}
      </Section>
    </Card>
  )
}

/**
 * The images stored on the machine (machine page redesign, 2026-12-11): one
 * line saying what the images take and what is free, with "Remove unused"
 * (the Free space dialog, the unused ones checked) and "Add from Docker";
 * then one table: the image (badge, name and tags, the machine default, where
 * it came from and the Sandboxes using it), when one last started from it,
 * its size, and its ⋯ (New Sandbox from this image, Remove). A bundled image
 * that is not the default while another bundled one is reads "earlier LayerFS
 * build" and is quieter. Rendered only at Stage 1 and when the machine runs
 * images (not the macOS host machine).
 */
export function ImagesSection({ m, images, onCreate, onAdd }: { m: MachineInfo, images: Query<SandboxImagesView>, /** New Sandbox from an image (its Id); absent where no Sandbox can be made here. */ onCreate?: ((image: string) => void) | undefined, /** Add from Docker (the dialog); absent where this computer's Docker is not asked. */ onAdd?: (() => void) | undefined }): ReactNode {
  const { t, tw, refusal, pruneImages, api } = useMachinesContext()
  const machineTitle = m.name
  const nameOf = useImageName()
  const answer = images.data
  const disk = useDiskLevel(m)
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [refused, setRefused] = useState<PruneAnswer['refused']>([])
  const [freeing, setFreeing] = useState(false)
  // Remove can be stopped while it waits its turn (§3B); a Stop's answer says what was not tried
  const hc = useHostCall(api)
  const [stopNote, setStopNote] = useState<string | null>(null)
  const restarting = useRestartWorker(m, images.reload)
  const restartGuard = usePressGuard(`restart:${m.name}:${m.state}`)
  if (answer && (answer.stage !== 1 || answer.mode === 'host')) return null
  const status = imagesStatus(answer, m.state)
  // removing needs a machine that answers now: not stopped, not an outdated worker, not a failed read
  const stopped = status !== 'fresh'
  const footing = status === 'failed' ? imagesFooter(answer, m.state) : null
  const rows = answer?.ready ?? []
  const names = new Map(rows.map((r) => [r.id, nameOf(r)]))
  const now = Date.now()
  const imagesBytes = rows.reduce((sum, r) => sum + (r.size ?? 0), 0)
  const free = disk.free ?? answer?.free ?? null
  const unused = rows.filter((r) => removable(r) && r.sandboxes <= 0 && r.state !== 'busy')
  const unusedBytes = unused.reduce((sum, r) => sum + (r.size ?? 0), 0)
  const defaultBundled = rows.some((r) => r.source === 'bundle' && answer?.default === r.id)
  const earlier = (r: ReadyImage) => r.source === 'bundle' && answer?.default !== r.id && defaultBundled
  const remove = async (id: string) => {
    setRemoving(id); setError(null); setRefused([]); setStopNote(null)
    try {
      const pruned = await pruneImages(m.name, [id], hc.begin())
      setRefused(pruned.refused)
      setStopNote(stoppedWords(t, pruned))
    } catch (e) { setError(e) } finally { hc.end(); setRemoving(null); images.reload() }
  }
  return (
    <section className={css.imgStored} aria-label={t('imagesOnMachine', { machine: machineTitle })} data-images-stored>
      <div className={css.imgHead} data-images-disk>
        <span className={css.imgHeadText}>
          <strong>{bytes(imagesBytes)}</strong> {t('imgHeadIn', { machine: machineTitle })}
          {free != null ? <span className={css.muted}> · {t('imgSpaceFree', { size: bytes(free) })}</span> : null}
        </span>
        {disk.total != null && free != null && disk.total > 0 ? (
          <Meter share={(disk.total - free) / disk.total} label={t('diskUse')} className={css.imgHeadMeter} />
        ) : null}
        <span className={css.columnSpacer} />
        {answer && !stopped && unused.length > 0 && (
          <Button variant="outline" size="sm" icon={<IconTrashOutlineRegular size={12} />} onClick={() => setFreeing(true)} data-remove-unused>
            {t('imgRemoveUnused', { size: bytes(unusedBytes) })}
          </Button>
        )}
        {onAdd && (
          <Button variant="outline" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={onAdd} data-add-from-docker>
            {t('imgAddFromDocker')}
          </Button>
        )}
      </div>
      {!answer
        ? images.error != null
          ? <MachineError error={images.error} title={t('imagesErrorTitle', { machine: machineTitle })} onRetry={images.reload} />
          : (
            <MachineSkeleton label={t('imagesLoading', { machine: machineTitle })}>
              {[0, 1, 2].map((i) => <SkeletonBlock key={i} className={css.skListRow} />)}
            </MachineSkeleton>
          )
        : rows.length === 0
          ? status === 'outdated' ? null
            : answer.stale
              ? <MachineError error={answer.stale} title={t('imagesErrorTitle', { machine: machineTitle })} onRetry={images.reload} />
              : <MachineEmpty icon={<SandboxGlyph size={22} />} title={t('imagesEmptyTitle', { machine: machineTitle })}
                  action={onAdd ? <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={12} />} onClick={onAdd}>{t('imgAddFromDocker')}</Button>
                    : <Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular size={12} />} onClick={() => images.reload()}>{t('imgRefresh')}</Button>} />
          : (
            <div className={css.imgTable}>
              <div className={clsx(css.imgTr, css.imgTh)} aria-hidden="true">
                <span />
                <span>{t('imgColImage')}</span>
                <span>{t('imgColLastUsed')}</span>
                <span className={css.imgNum}>{t('imgColSize')}</span>
                <span />
              </div>
              <ul className={css.imgRows} aria-label={t('imagesOnMachine', { machine: machineTitle })}>
                {rows.map((r) => {
                  const bundle = r.source === 'bundle'
                  const old = earlier(r)
                  const label = bundle ? { registry: '', repo: names.get(r.id) ?? '', tags: [] } : imageLabel(names.get(r.id) ?? r.name, r.refs)
                  const ago = agoWords(r.lastUsed, now)
                  const inUse = Math.max(0, r.sandboxes)
                  const canRemove = !stopped && removable(r) && inUse <= 0 && r.state !== 'busy'
                  const whyNot = !removable(r) ? t('imgRemoveBundled') : inUse > 0 ? t('inUseBy', { n: String(inUse) }) : stopped ? t('imagesStoppedNote', { machine: machineTitle }) : r.state === 'busy' ? t('imgStateBusy') : undefined
                  const origin = old ? t('imgEarlierBuild') : t(bundle ? (answer.default === r.id ? 'imgThisBuild' : 'imgBundled') : r.source === 'machine' ? 'imgFromMachine' : 'imgCopiedFromDocker')
                  const usedBy = inUse > 0 ? t(inUse === 1 ? 'imgUsedByOne' : 'imgUsedBy', { n: String(inUse) }) : t('imgUnused')
                  return (
                    // where it came from and who uses it are the row's tooltip; only "unused" shows, as a quiet badge (design spec, 2026-12-11)
                    <li key={r.id} className={css.imgTr} data-stored-image={names.get(r.id)} data-earlier={old || undefined} title={[`${origin} · ${usedBy}`, ...r.refs, r.id].join('\n')}>
                      <ImageBadge repo={label.repo} bundle={bundle} off={old} />
                      <span className={css.imgRowMain}>
                        <span className={css.imgStoredName}>
                          <ImageTitle label={label} />
                          {answer.default === r.id && <span className={css.imgDefault}>{t('imgDefault')}</span>}
                          {inUse <= 0 && <span className={css.imgUnused} data-image-unused>{t('imgUnused')}</span>}
                        </span>
                        {r.state && (
                          <span className={clsx(css.imgRowSub, css.imgWarn)} data-image-state={r.state}
                            title={r.state === 'busy' ? t('imgStateBusyTip', { phase: r.op?.phase ?? '…' }) : t('imgStatePartialTip', { size: bytes(r.staged ?? r.size), fix: r.fix ?? '' })}>
                            {t(r.state === 'busy' ? 'imgStateBusy' : 'imgStatePartial')}
                          </span>
                        )}
                      </span>
                      <span className={css.imgRowSub}>{ago ? tw(ago) : t('imgNever')}</span>
                      <span className={css.imgNum}>{bytes(r.size)}</span>
                      <span className={css.imgRowMenu}>
                        <MoreMenu label={t('imgRowMenu', { image: names.get(r.id) ?? r.id })}>
                          {(close) => (
                            <>
                              <MenuItemButton icon={<IconPlusOutlineRegular size={14} />} disabled={!onCreate || !r.usable}
                                disabledReason={!r.usable ? t('imgCannotRun', { reason: tw(reasonWords(r.reason)) }) : !onCreate ? t('sandboxAfterPower') : undefined}
                                onSelect={() => { close(); onCreate?.(r.id) }} data-new-sandbox-image={names.get(r.id)}>
                                {t('imgNewSandboxFrom')}
                              </MenuItemButton>
                              <MenuItemButton separatorBefore danger icon={<IconTrashOutlineRegular size={14} />} disabled={!canRemove || removing !== null} disabledReason={canRemove ? undefined : whyNot}
                                onSelect={() => { close(); void remove(r.id) }} data-remove-image={names.get(r.id)}>
                                {removing === r.id ? t('imageRemoving') : t('imageRemove')}
                              </MenuItemButton>
                            </>
                          )}
                        </MoreMenu>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
      {answer && (status === 'outdated' || footing) && (
        <div className={css.imgStoredFoot}>
          {status === 'outdated'
            ? (
              <div className={css.imagesOutdated} role="status">
                <p>{t('imagesWorkerOutdated', { machine: machineTitle })}</p>
                <Button variant="outline" size="sm" disabled={restarting.pending !== null || restartGuard.settling} aria-disabled={restartGuard.settling || undefined} onClick={restartGuard(() => void restarting.restart())}>
                  {restarting.pending ? t('restartingWorker') : t('restartWorker')}
                </Button>
              </div>
            )
            : footing ? <p>{tw(footing)}</p> : null}
        </div>
      )}
      {restarting.confirm}
      {restarting.error != null && <Refusal error={restarting.error} labels={refusal} compact className={css.errorText} />}
      {error != null && <Refusal error={error} labels={refusal} compact className={css.errorText} />}
      <Refused refused={refused} names={names} machine={m.name} />
      {stopNote && <p className={css.muted} role="status" data-prune-stopped>{stopNote}</p>}
      <PruneProgress hc={hc} machine={m.name} />
      {freeing && <FreeSpaceDialog machine={m} onClose={() => { setFreeing(false); images.reload() }} />}
    </section>
  )
}

/**
 * Free space on a machine: one checkbox per removable image, the unused ones
 * preselected and the ones in use disabled. `need` (from New Sandbox, or a
 * create refused Capacity) is said beside what the choice frees. `onClose`
 * says whether anything was removed.
 */
export function FreeSpaceDialog({ machine, need, onClose }: { machine: MachineRef, need?: number | null | undefined, onClose: (freed: boolean) => void }): ReactNode {
  const { t, tw, refusal, pruneImages, api } = useMachinesContext()
  const machineTitle = machine.name
  const images = useSandboxImages(machine)
  // the removal stops between images (§3B): the one running finishes, the next never starts
  const hc = useHostCall(api)
  const [stopNote, setStopNote] = useState<string | null>(null)
  const nameOf = useImageName()
  /** Images LayerFS refused to remove in this dialog, with its words: unchecked and held, whatever the listing still counts. */
  const [held, setHeld] = useState<ReadonlyMap<string, string>>(new Map())
  const { rows, preselected } = freeSpaceRows(images.data, held)
  // undefined: not touched yet, the unused images are checked
  const [picked, setPicked] = useState<string[] | undefined>(undefined)
  const checked = (picked ?? preselected).filter((id) => !held.has(id) && rows.some((r) => r.id === id && r.sandboxes <= 0))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [refused, setRefused] = useState<PruneAnswer['refused']>([])
  const [freed, setFreed] = useState(false)
  const names = new Map(rows.map((r) => [r.id, nameOf(r)]))
  const close = () => { if (!busy) onClose(freed) }
  const remove = async () => {
    setBusy(true); setError(null); setRefused([]); setStopNote(null)
    try {
      const answer = await pruneImages(machine.name, checked, hc.begin())
      const any = freed || answer.removed.length > 0
      setFreed(any)
      setPicked(undefined)
      if (!answer.refused.length && !answer.stopped) { setBusy(false); onClose(any); return }
      // stopped: the dialog stays, saying what went and what was not tried
      setStopNote(stoppedWords(t, answer))
      setRefused(answer.refused)
      setHeld((now) => new Map([...now, ...answer.refused.map((r) => [r.id, r.message] as const)]))
      images.reload()
    } catch (e) { setError(e) } finally { hc.end() }
    setBusy(false)
  }
  const toggle = (id: string, on: boolean) => setPicked((now) => {
    const base = (now ?? preselected).filter((x) => x !== id)
    return on ? [...base, id] : base
  })
  return (
    <Modal open onClose={close} title={t('freeSpaceTitle', { machine: machineTitle })} description={t('freeSpaceBody')} closeLabel={t('close')}
      className={clsx(css.dialog, css.modalDialog)} contentClassName={css.dialogContent}
      footer={(
        <>
          <Button variant="outline" disabled={busy} onClick={close}>{t('cancel')}</Button>
          <Button variant="primary" disabled={busy || checked.length === 0} onClick={() => void remove()}>
            {busy ? t('imageRemoving') : checked.length === 1 ? t('removeImagesOne') : t('removeImages', { n: String(checked.length) })}
          </Button>
        </>
      )}>
      <div className={css.form}>
        {!images.data
          ? images.error != null
            ? <MachineError compact error={images.error} title={t('imagesErrorTitle', { machine: machineTitle })} onRetry={images.reload} />
            : (
              <MachineSkeleton label={t('imagesLoading', { machine: machineTitle })}>
                {[0, 1, 2].map((i) => <SkeletonBlock key={i} className={css.skListRow} />)}
              </MachineSkeleton>
            )
          : rows.length === 0
            ? <MachineEmpty compact title={t('freeSpaceNone', { machine: machineTitle })} />
            : (
              <ul className={css.freeList}>
                {rows.map((r) => {
                  const used = r.sandboxes > 0
                  const no = held.get(r.id)
                  return (
                    <li key={r.id} className={css.freeRow} data-held={no !== undefined || undefined}>
                      <Checkbox checked={checked.includes(r.id)} disabled={busy || used || no !== undefined} label={names.get(r.id) ?? r.id}
                        title={r.refs.join('\n') || undefined} onChange={(on) => toggle(r.id, on)} className={css.freeCheck} />
                      <span className={css.imageTag}>{bytes(r.size)}</span>
                      {no !== undefined
                        ? <span className={css.imageTag} data-off title={no}>{t('imageNotRemoved')}</span>
                        : <span className={css.imageTag} data-off={used || undefined}>{used ? t('inUseBy', { n: String(r.sandboxes) }) : t('imagesUnused')}</span>}
                    </li>
                  )
                })}
              </ul>
            )}
        {images.data && rows.length > 0 && <p className={css.muted}>{tw(freesWords(rows, checked, need))}</p>}
        {error != null && <Refusal error={error} labels={refusal} className={css.errorText} />}
        <Refused refused={refused} names={names} machine={machine.name} onLeave={close} />
        {stopNote && <p className={css.muted} role="status" data-prune-stopped>{stopNote}</p>}
        <PruneProgress hc={hc} machine={machine.name} />
      </div>
    </Modal>
  )
}
