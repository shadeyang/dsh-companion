import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

// Existing DSH workspaces are identified by their canonical path. A migrated Mac
// may have a link here to preserve its original session directory.
export function workspace(run) {
  const path = join(run, 'work')
  try {
    return lstatSync(path).isSymbolicLink() ? realpathSync(path) : path
  } catch (error) {
    if (error.code === 'ENOENT') return path
    throw error
  }
}
