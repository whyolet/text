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

import * as db from "./db.js";
import {mem} from "./db.js";
import {isDateTag, openScreen, screenTypes} from "./nav.js";
import {getQueryFromSel} from "./sel.js";
import {hide, ib, ic, o, on, onClick, ui} from "./ui.js";

/// addToRecentTags

export const addToRecentTags = async (tag) => {
  const recentTags = mem.recentTags;
  const i = recentTags.indexOf(tag);
  if (i !== -1) recentTags.splice(i, 1);
  recentTags.unshift(tag);
  if (recentTags.length > 7) recentTags.pop();
  await db.saveConf(db.conf.recentTags);
};

/// initSearchUI

export const initSearchUI = () => {
  ui.searchInput = o("input", {
    placeholder: "Search…",
  });
  on(ui.searchInput, "input", onSearchInput);

  ui.found = o(".items");

  ui.search = o(".search",
    ic("search"),
    ui.searchInput,
    ib("close", "x", onClearOrBack),
    ui.found,
  );
  hide(ui.search);
};

/// onSearch

export const onSearch = async () => {
  const query = getQueryFromSel();
  if (query) mem.searchQuery = query;
  await openScreen(screenTypes.search);
};

/// openSearch

export const openSearch = () => {
  ui.searchInput.value = mem.searchQuery;
  ui.searchInput.focus();

  onSearchInput();
};

/// onSearchInput

const onSearchInput = () => {
  if (!ui.isActive) return;

  const items = [];
  const query = ui.searchInput.value;
  mem.searchQuery = query;

  if (query) {
    const lowerQuery = query.toLowerCase();
    const inTags = [];
    const inTexts = [];

    for (const page of Object.values(mem.pages)) {
      if (
        page.text &&
        page
        .tag
        .toLowerCase()
        .includes(lowerQuery)
      ) inTags.push(page.tag);

      if (
        page
        .text
        .toLowerCase()
        .includes(lowerQuery)
      ) inTexts.push(page.tag);
    }

    if (
      !inTags.length &&
      !inTexts.length
    ) addHeader(items, "search_off", "Not found!");

    if (inTags.length) {
      addHeader(items, "folder_open", "Found in tag");
      inTags.sort();
      for (const tag of inTags) add(items, tag);
    }

    if (inTexts.length) {
      addHeader(items, "find_in_page", "Found in text");
      inTexts.sort();
      for (const tag of inTexts) add(items, tag, {find: true});
    }
  } else {
    items.push(o(".item header",
      ic("history"),
      "Recent",
    ));

    for (const tag of mem.recentTags) add(items, tag);

    const tags = [], dates = [];
    for (const page of Object.values(mem.pages)) {
      if (!page.text) continue;

      if (isDateTag(page.tag)) {
        dates.push(page.tag);
      } else tags.push(page.tag);
    }

    if (tags.length) {
      addHeader(items, "folder_open", "All tags");
      tags.sort();
      for (const tag of tags) add(items, tag);
    }

    if (dates.length) {
      addHeader(items, "calendar_month", "All dates");
      dates.sort();
      for (const tag of dates) add(items, tag);
    }
  }

  ui.found.textContent = "";
  for (const item of items) {
    ui.found.appendChild(item);
  }
};

/// addHeader

const addHeader = (items, icon, text) => {
  items.push(o(".item header",
    ic(icon),
    text,
  ));
};

/// add

const add = (items, tag, props) => {
  const {find} = props ?? {};
  const el = o(".item button", tag);
  if (tag === mem.page.tag) {
    onClick(el, () => {
      mem.fromSearch = find;
      history.back();
    });
  } else onClick(el, () => {
    mem.fromSearch = find;
    openScreen(screenTypes.page, {
      replace: true,
      tag,
    });
  });
  items.push(el);
};

/// onClearOrBack

const onClearOrBack = () => {
  if (ui.searchInput.value) {
    ui.searchInput.value = "";
    onSearchInput();
  } else history.back();
};
