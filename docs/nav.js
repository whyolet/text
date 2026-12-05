/*
 * Whyolet Text - personal tasks/text editor.
 * Copyright (C) 2026  Denis Ryzhkov <denisr@denisr.com>
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import {anchor} from "./anchor.js";
import {getId} from "./crypto.js";
import * as db from "./db.js";
import {mem} from "./db.js";
import {hideFindForm, onFindNext, showFindForm} from "./find.js";
import {applyFont, hideFontForm} from "./font.js";
import {onRedirect, sync} from "./gdrive.js";
import {hideLineForm} from "./line.js";
import {getPersisted, tryPersist} from "./local.js";
import {getDone, getPage, openPage, openPageByTag, save, splitDoneText, zeroCursor} from "./page.js";
import {openSearch} from "./search.js";
import {check, getSel, setSel} from "./sel.js";
import {ask, choose, closeDialog, enter, fatal, getDateInput, debounce, hide, hideOverlay, mi, o, on, say, show, showDateInput, showOverlay, toast, ui, warn} from "./ui.js";

export const folder = "📂";
const folderCodePoint = folder.codePointAt(0);

let depth = 0;
let ignoreBackOrForward = 0;

/// getNow in UTC

export const getNow = () => (new Date()).toISOString();

/// getLocalDate, getToday

export const getLocalDate = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const getToday = () => getLocalDate(new Date());

/// addDays, addMonths

const addDays = (days, base) => {
  const date = base ?
    new Date(base)
    : new Date();
  date.setDate(date.getDate() + days);
  return date;
};

const addMonths = (months, base) => {
  const date = base ?
    new Date(base)
    : new Date();
  const day = date.getDate();
  date.setMonth(date.getMonth() + months);
  if (date.getDate() !== day) date.setDate(0); // End of previous month.
  return date;
};

/// getNextDate

export const getNextDate = (props) => {
  const {forward = true} = props ?? {};
  const {tag} = mem.page;
  if (!isDateTag(tag)) return;

  const date = new Date(tag);
  date.setUTCDate(
    date.getUTCDate() +
    (forward ? 1 : -1)
  );
  return date.toISOString().split("T")[0];
};

/// getWeekday

export const getWeekday = (dateTag) => new Intl.DateTimeFormat(
  undefined,
  {weekday: "short"},
).format(new Date(dateTag + "T00:00:00"));

/// isDateTag

export const isDateTag = (tag) => /^\d+-\d{2}-\d{2}$/.test(tag);

/// getAppLock
///
/// Usage: getAppLock();
/// Note NO `await` to avoid blocking current thread.
/// Banner is shown when another tab calls `getAppLock`, stealing our lock.

export const getAppLock = async () => {
  try {
    await navigator.locks.request(
      "app",
      {steal: true},
      () => new Promise(() => {}),
    );
  } catch {}

  await fatal(
    "Paused!",
    `
You've opened ${ui.appName}
in another tab.
    `,
  );
};

/// onMessage

const onMessage = (event) => {
  if (event.origin !== location.origin || !ui.isActive) return;

  if (event.data.type === "oauth-redirect") {
    onRedirect(event.data.hash);
  }
};

/// openFirstScreen

export const openFirstScreen = async () => {
  applyFont();

  const replace = !!(
    history.state &&
    history.state.screenId !== ui.bedrock
  );

  if (history.state) {
    depth = history.state.depth ?? 0;
  } else {
    history.replaceState({
      depth,
      screenId: ui.bedrock,
    }, "");
    // `openScreen` will `pushState` so we will have at least two states to detect "Back".
  }

  await openScreen(screenTypes.page, {
    replace,
    tag: getToday(),
    withoutSave: true,
  });

  if (mem.isSecret) {
    hide(ui.sync);
  } else {
    show(ui.sync);
    if (mem.syncSeconds) {
      // On open with data,
      // sync not waiting for syncSeconds,
      // but still give time for overlay to hide.
      const seconds = mem.pagesUpdated ? 2 : mem.syncSeconds;
      setTimeout(sync, seconds * 1000);
    }
  }

  const persisted = await getPersisted();
  if (!persisted) await tryPersist();
};

/// openScreen, screenTypes

export const screenTypes = Object.seal({
  page: "page",
  search: "search",
});

export const openScreen = async (type, props) => {
  const {replace, historyOnly} = props ?? {};
  delete props?.replace;
  delete props?.historyOnly;

  const screenId = getId();
  mem.screens[screenId] = {type, props};

  if (replace) {
    history.replaceState({
      depth,
      screenId,
    }, "");
  } else {
    depth++;
    history.pushState({
      depth,
      screenId,
    }, "");
  }

  // `pushState/replaceState` never triggers `popstate/onSetState`, so we do.
  if (!historyOnly) await onSetState({state: {
    depth,
    screenId,
  }});
};

/// onSetState

const onSetState = async (event) => {
  if (!event.state || !ui.isActive) return;

  const isBackOrForward = event.type === "popstate";

  if (
    isBackOrForward &&
    ignoreBackOrForward > 0
  ) {
    ignoreBackOrForward--;
    return;
  }

  if (
    isBackOrForward &&
    (ui.overlay || event.state.screenId === ui.bedrock)
  ) {
    closeDialog();

    const isBack = event.state.depth < depth;

    // Restore history states to detect "Back".
    ignoreBackOrForward++;
    if (isBack) {
      history.forward();
    } else history.back();
    return;
  }

  depth = event.state.depth;

  const {screenId} = event.state;
  if (!screenId) return;

  const screen = mem.screens[screenId];
  if (!screen) return;

  const {withoutSave} = screen.props ?? {};
  if (!withoutSave) await save();

  for (const screenType in screenTypes) {
    const el = ui[screenType];
    if (screenType === screen.type) {
      show(el);
    } else if (el) hide(el);
  }

  if (screen.type === screenTypes.page) {
    const {tag} = screen.props;
    await openPageByTag(tag);

    if (mem.fromSearch) {
      mem.fromSearch = false;
      if (mem.searchQuery) {
        showFindForm({
          withoutChanges: true,
        });
        ui.findInput.value = mem.searchQuery;
        Object.assign(mem.page, zeroCursor);
        await onFindNext();
      }
    }

  } else if (screen.type === screenTypes.search) {
    openSearch();

  } else throw Error(screen.type);
};

/// initNavUI

export const initNavUI = () => {
  on(window, "message", onMessage);
  on(window, "popstate", onSetState);
  on(document, "focusin", onFocus);

  ui.attic = o(".attic collapsible collapsed");
  ui.attic2 = o(".attic collapsible collapsed");
  ui.openDateInput = getDateInput(onOpenDateInput);
  ui.moveToDateInput = getDateInput(onMoveToDateInput);
};

/// hideAtticForms

export const hideAtticForms = () => {
  hideFontForm();
  hideLineForm();
  hideFindForm();
};

/// onOpenDate, onOpenDateInput

export const onOpenDate = () => {
  showDateInput(ui.openDateInput);
};

const onOpenDateInput = async (date) => {
  if (date === mem.page.tag) return;

  await openScreen(screenTypes.page, {tag: date});
};

export const onOpenDateOrToday = async () => {
  const today = getToday();
  if (mem.page.tag === today) {
    onOpenDate();
  } else await onOpenDateInput(today);
};

/// onOpenTag

export const onOpenTag = async () => {
  const {text, selStart: cursor} = mem.page;
  const {start, end, withFolder} = detectTag(text, cursor);

  const folderAndTag = text.slice(start, end);
  let insert = withFolder ? "" : folder;
  let tag = folderAndTag.replaceAll(folder, "");

  if (!tag) {
    tag = await enter("Enter new tag:");
    if (tag === null) return;

    tag = tag?.trim();
    if (!tag) {
      toast("It's empty!", {warn: true});
      return;
    }

    insert += tag;
  }

  if (tag && isLink(tag)) {
    open(tag);
    return;
  }

  if (insert) {
    mem.protectedLength += insert.length;
    ui.ta.setRangeText(insert, start, start);
    await save();
  }

  if (tag === mem.page.tag) {
    toast("It's opened already!");
    return;
  }

  await openScreen(screenTypes.page, {tag});
};

/// detectTag

export const detectTag = (text, cursor) => {
  const head = text.slice(0, cursor);
  const tail = text.slice(cursor);

  const start = head.search(/\S*$/);
  let end = cursor + tail.match(/\S*/)[0].length;

  if (
    end > start &&
    text[end - 1] === ':'
  ) end--;

  const withFolder = text.codePointAt(start) === folderCodePoint;

  return {
    start,
    end,
    withFolder,
  };
};

/// isLink

const isLink = (s) => {
  if (
    URL.canParse &&
    !URL.canParse(s)
  ) return false;

  try {
    new URL(s);
  } catch {
    return false;
  }

  return true;
};

/// onBack

export const onBack = () => {
  // In case `back()` does nothing, hint to click "open" first.
  toast("No way back!", {
    isShy: true,
  });

  history.back();
};

/// onOpenHome

export const homeTag = "Home";

export const onOpenHome = async () => {
  if (mem.page.tag === homeTag) {
    toast("You are home already!");
    return;
  }

  await openScreen(screenTypes.page, {tag: homeTag});
};

/// showOrHideOverdue, onMoveOverdue

export const showOrHideOverdue = () => {
  const today = getToday();
  if (mem.page?.tag !== today) {
    hide(ui.moveOverdue);
    return;
  }

  for (const page of Object.values(mem.pages)) {
    if (!isOverdue(page, today)) continue;

    show(ui.moveOverdue);
    return;
  }

  hide(ui.moveOverdue);
};

const isOverdue = (page, today) => (
  page.tag < today &&
  isDateTag(page.tag) &&
  !page.done
);

export const onMoveOverdue = async () => {
  const today = getToday();
  if (mem.page.tag !== today) {
    // Midnight happened.
    await openScreen(screenTypes.page, {tag: today});
    await say("Welcome to a new day!");
    await onMoveOverdue();
    return;
  }

  if (!await ask(
`Move overdue to today?

${check} Done lines
and text after ${anchor}
will not be moved.`
  )) return;

  const overdueTags = [];
  for (const page of Object.values(mem.pages)) {
    if (isOverdue(page, today)) overdueTags.push(page.tag);
  }
  overdueTags.sort();

  const now = getNow();
  const parts = [];
  let hasPrev = false;

  for (const tag of overdueTags) {
    const page = mem.pages[tag];
    const {notDoneText, doneText} = splitDoneText(page);

    if (notDoneText) parts.push(notDoneText);

    Object.assign(page, {
      text: doneText,
      done: true,
      edited: now,
    }, zeroCursor);

    await db.savePage(page, {
      hasPrev,
      hasNext: true,
    });

    hasPrev = true;
  }

  const text = mem.page.text.trim();
  if (text) parts.push(text);

  Object.assign(mem.page, {
    text: parts.join("\n"),
    edited: now,
  }, zeroCursor);

  mem.page.done = getDone(mem.page);
  await db.savePage(mem.page, {hasPrev});
  await openPage(mem.page);
};

/// onMoveToNext, onMoveToDate, onMoveToDateInput

export const onMoveToNext = async () => {
  const nextDate = getNextDate({
    forward: true,
  }) ?? getToday();
  await onMoveToDateInput(nextDate);
};

export const onMoveToDate = async () => {
  const {start, end} = getSel({wholeLines: true});
  setSel(start, end);
  const t = addDays(0);

  const action = await choose(
    "Move to",
    mv(t, "Today"),
    mv(addDays(1, t), "Tomorrow"),
    mv(addDays(4, t), "Half Week"),
    mv(addDays(7, t), "Next Week"),
    mv(addMonths(1, t), "Next Month"),
    mv(addMonths(12, t), "Next Year"),
    mi(
      "calendar_month",
      "Select in Calendar",
      () => showDateInput(
        ui.moveToDateInput,
      )
    ),
  );
  if (!action) return;

  await action();
};

const mv = (dateObj, label) => {
  const date = getLocalDate(dateObj);
  if (date === mem.page.tag) return null;

  return mi(
    null,
    o("span.mono", `${getWeekday(date)} ${date} ${label}`),
    () => onMoveToDateInput(date),
  );
};

const onMoveToDateInput = async (date) => {
  const {start, end, part} = getSel({
    wholeLines: true,
    withNewline: true,
  });

  ui.ta.setRangeText("", start, end, "end");
  await save({hasNext: true});
  mem.protectedLength = mem.page.text.length;

  const page = getPage(date);

  const parts = [
    page.text.trim(),
    part.trim(),
  ].filter(value => value);

  Object.assign(page, {
    text: parts.join("\n"),
    edited: getNow(),
  }, zeroCursor);

  page.done = getDone(page);
  await db.savePage(page, {hasPrev: true});
  showOrHideOverdue();
  toast(`Moved to ${date}`);
};

/// onFocus

const onFocus = (event) => {
  // Set `ui.focusedInput` only if it should be supported by `focused: true` actions.

  const el = event.target;
  if ([
    ui.ta,
    ui.dialogInput,
    ui.findInput,
    ui.replaceInput,
  ].includes(el)) ui.focusedInput = el;
  // `document.activeElement` may be `body` on button click!
};

/// switchDb

export const switchDb = async (passphrase) => {
  if (mem.isSyncing) {
    await askRetrySwitchDb();
    return;
  }

  showOverlay(`
Opening the door
to another world
in the Multiverse...
  `);

  clearTimeout(mem.syncTimerId);
  db.close();
  hideAtticForms();

  // Give time for attic animation
  // and to read the message.
  setTimeout(async () => {
    if (mem.isSyncing) {
      await askRetrySwitchDb();
      return;
    }

    await db.load(passphrase);
    await openFirstScreen();
    hideOverlay();
  }, 1500);
};

const askRetrySwitchDb = async () => {
  await warn(`
Sync is in progress…

Please try again later!
  `);
};

/// idle

export const unidle = () => debounce("idle", 1000*60*5, onIdle);

const onIdle = () => {
  if (mem.isSecret) switchDb("");
};
