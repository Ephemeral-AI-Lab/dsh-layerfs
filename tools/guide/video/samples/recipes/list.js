// Print each recipe's title line.
const fs = require('fs')
for (const f of fs.readdirSync(__dirname).filter((f) => f.endsWith('.txt')).sort()) {
  console.log(fs.readFileSync(`${__dirname}/${f}`, 'utf8').split('\n')[0])
}
