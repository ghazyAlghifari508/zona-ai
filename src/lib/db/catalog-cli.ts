import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import {
  bootstrapModelCatalog,
  exportModelCatalog,
} from '../models/catalog-bootstrap'
import { logServerFailure } from '../utils/server-log'
import { databaseClient } from './index'

const [action, path = 'src/lib/db/model-catalog.bootstrap.json'] =
  process.argv.slice(2)

try {
  if (action === 'export') {
    const catalog = await exportModelCatalog()
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, `${JSON.stringify(catalog, null, 2)}\n`, {
      flag: 'wx',
    })
    console.log(
      `Exported ${catalog.models.length} catalog models and ${catalog.aliases.length} aliases.`,
    )
  } else if (action === 'bootstrap') {
    const snapshot: unknown = JSON.parse(await readFile(path, 'utf8'))
    const result = await bootstrapModelCatalog(snapshot)
    console.log(
      result.initialized
        ? 'Model catalog initialized.'
        : 'Model catalog already initialized.',
    )
  } else {
    throw new Error('Expected export or bootstrap')
  }
} catch {
  logServerFailure(
    `database.catalog_${action === 'export' ? 'export' : 'bootstrap'}_failed`,
  )
  process.exitCode = 1
} finally {
  await databaseClient.end()
}
