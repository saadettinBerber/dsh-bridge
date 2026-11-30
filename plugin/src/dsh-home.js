import { homedir } from 'node:os'
import { join } from 'node:path'

/** The directory dsh keeps its state in: DSH_HOME, else ~/.dsh. */
export function dshHome(env = process.env) {
  return env.DSH_HOME ?? join(homedir(), '.dsh')
}
