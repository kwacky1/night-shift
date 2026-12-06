// The public action API. Everything that changes game state goes through dispatch(action),
// so the week 2 MCP bridge can drive the game with exactly the same vocabulary as the UI.

export const ActionTypes = Object.freeze({
  HYDRATE: 'HYDRATE',
  BOOT_COMPLETE: 'BOOT_COMPLETE',
  CLOCK_IN: 'CLOCK_IN',
  TICK: 'TICK',
  OPEN_FILE: 'OPEN_FILE',
  WINDOW_CLOSE: 'WINDOW_CLOSE',
  WINDOW_FOCUS: 'WINDOW_FOCUS',
  WINDOW_MOVE: 'WINDOW_MOVE',
  WINDOW_MINIMISE: 'WINDOW_MINIMISE',
  SELECT_FILE: 'SELECT_FILE',
  SELECT_SET: 'SELECT_SET',
  MOVE_ICONS: 'MOVE_ICONS',
  RENAME_FILE: 'RENAME_FILE',
  PUZZLE_APPLY_OP: 'PUZZLE_APPLY_OP',
  PUZZLE_UNDO: 'PUZZLE_UNDO',
  PUZZLE_RESET: 'PUZZLE_RESET',
  BLAME_SUBMIT: 'BLAME_SUBMIT',
  PUZZLE_ENTER_KEY: 'PUZZLE_ENTER_KEY',
  CHAT_SEND: 'CHAT_SEND',
  CHAT_READ: 'CHAT_READ',
  DISMISS_ALERT: 'DISMISS_ALERT',
  DRIVE_REPORT: 'DRIVE_REPORT',
  WAIT_FOR_AUDIT: 'WAIT_FOR_AUDIT',
  NEW_SHIFT: 'NEW_SHIFT',
  TIP: 'TIP',
});

export const ACTION_TYPE_LIST = Object.freeze(Object.values(ActionTypes));

const T = ActionTypes;

export const actions = Object.freeze({
  hydrate: (state) => ({ type: T.HYDRATE, state }),
  bootComplete: () => ({ type: T.BOOT_COMPLETE }),
  clockIn: () => ({ type: T.CLOCK_IN }),
  tick: (minutes = 1) => ({ type: T.TICK, minutes }),
  openFile: (id) => ({ type: T.OPEN_FILE, id }),
  closeWindow: (id) => ({ type: T.WINDOW_CLOSE, id }),
  focusWindow: (id) => ({ type: T.WINDOW_FOCUS, id }),
  moveWindow: (id, x, y) => ({ type: T.WINDOW_MOVE, id, x, y }),
  minimiseWindow: (id) => ({ type: T.WINDOW_MINIMISE, id }),
  selectFile: (folderId, id, { shift = false, ctrl = false } = {}) => ({ type: T.SELECT_FILE, folderId, id, shift, ctrl }),
  selectSet: (folderId, ids) => ({ type: T.SELECT_SET, folderId, ids }),
  moveIcons: (ids, dx, dy) => ({ type: T.MOVE_ICONS, ids, dx, dy }),
  renameFile: (id, name) => ({ type: T.RENAME_FILE, id, name }),
  applyOp: (puzzleId, opIndex) => ({ type: T.PUZZLE_APPLY_OP, puzzleId, opIndex }),
  undo: (puzzleId) => ({ type: T.PUZZLE_UNDO, puzzleId }),
  resetPuzzle: (puzzleId) => ({ type: T.PUZZLE_RESET, puzzleId }),
  waitForAudit: () => ({ type: T.WAIT_FOR_AUDIT }),
  blameSubmit: (suspect, evidence = [], statement = '') => ({ type: T.BLAME_SUBMIT, suspect, evidence, statement }),
  enterKey: (puzzleId, opIndex, mask) => ({ type: T.PUZZLE_ENTER_KEY, puzzleId, opIndex, mask }),
  // from: 'player' | 'intern'. The scripted fallback intern passes { scripted: true, topic }.
  chatSend: (text, from = 'player', extra = {}) => ({ type: T.CHAT_SEND, text, from, ...extra }),
  chatRead: () => ({ type: T.CHAT_READ }),
  dismissAlert: () => ({ type: T.DISMISS_ALERT }),
  // GEARGRIND.EXE reports a few times a second: charge earned since the last report, metres driven,
  // new stalls, and the generator's coarse status (for the intern's whoami).
  driveReport: ({ charge = 0, distance = 0, stalls = 0, running = false, stalled = false, gear = 0, rpm = 0 } = {}) => ({
    type: T.DRIVE_REPORT,
    charge,
    distance,
    stalls,
    running,
    stalled,
    gear,
    rpm,
  }),
  // Only valid on the end-of-shift screen. freshState is createInitialState(data).
  newShift: (freshState) => ({ type: T.NEW_SHIFT, state: freshState }),
  // A one-off onboarding tip (core/tips.js). relay: a real intern is on the line, so it gets a
  // SYSTEM line to pass on instead of the scripted intern saying it.
  showTip: (id, { relay = false } = {}) => ({ type: T.TIP, id, relay }),
});
