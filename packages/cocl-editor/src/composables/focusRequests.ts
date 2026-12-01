/**
 * What another view asks of a constraint file when it opens it: show the
 * constraints of a class, or start a new one for it ("Constraints für
 * Table" from a row of the CWM editor).
 *
 * The request waits here by file path until the editor of that file takes
 * it - right after loading, or at once when the file is already open.
 */
import { shallowReactive } from 'tsm:vue'

export interface FocusRequest {
  /** The context class, as the file names it (`nsURI#//Name`) */
  contextClass: string
  /** Further names of the same class and its supertypes that count as a match */
  matches?: string[]
  /** A new constraint for the class instead of picking an existing one */
  create?: boolean
}

const requests = shallowReactive(new Map<string, FocusRequest>())

/** Asks the editor of the file to show a class's constraints, or to add one */
export function requestFocus(filePath: string, request: FocusRequest): void {
  requests.set(filePath, request)
}

/** The waiting request of a file, if any - reactive, so an open editor sees it come */
export function pendingFocus(filePath: string): FocusRequest | undefined {
  return requests.get(filePath)
}

/** Takes the file's request out, so it is applied once */
export function takeFocus(filePath: string): FocusRequest | undefined {
  const request = requests.get(filePath)
  requests.delete(filePath)
  return request
}
