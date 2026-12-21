import { writeFile, mkdir } from 'node:fs/promises'
import { seed } from '../data/catalogue.js'
await mkdir('data/generated', { recursive: true })
for (const [name, rows] of Object.entries(seed())) {
  const path = 'data/generated/' + name
  const csv = (v) =>
    '"' + String(typeof v === 'object' ? JSON.stringify(v) : v).replaceAll('"', '""') + '"'
  await writeFile(path + '.json', JSON.stringify(rows, null, 2) + '\n')
  await writeFile(
    path + '.csv',
    [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map(csv).join(','))].join(
      '\r\n',
    ) + '\r\n',
  )
  console.log(name, rows.length)
}
