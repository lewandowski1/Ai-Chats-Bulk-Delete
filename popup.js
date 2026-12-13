// The extension API: `browser` in Firefox, `chrome` in Chrome. Both return promises.
const ext = globalThis.browser ?? globalThis.chrome;
const $ = (id) => document.getElementById(id);
const fmt = (n) => (n || 0).toLocaleString();

function show(stats = {}) {
  $('total').textContent = fmt(stats.total);
  $('total-label').textContent = stats.total === 1 ? 'chat deleted' : 'chats deleted';
  $('aiMode').textContent = fmt(stats.aiMode);
  $('gemini').textContent = fmt(stats.gemini);
  $('claude').textContent = fmt(stats.claude);
  $('chatgpt').textContent = fmt(stats.chatgpt);
}

$('version').textContent = 'v' + ext.runtime.getManifest().version;
ext.storage.local.get('stats').then(({ stats }) => show(stats));
ext.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.stats) show(changes.stats.newValue);
});

// Resetting takes a second click so the count isn't lost by accident.
const reset = $('reset');
let armTimer = 0;
reset.addEventListener('click', async () => {
  if (!reset.classList.contains('armed')) {
    reset.classList.add('armed');
    reset.textContent = 'Click again to reset';
    armTimer = setTimeout(() => {
      reset.classList.remove('armed');
      reset.textContent = 'Reset';
    }, 3000);
    return;
  }
  clearTimeout(armTimer);
  await ext.storage.local.remove('stats');
  show({});
  reset.classList.remove('armed');
  reset.textContent = 'Reset';
});

// ---------- the floating bar's switch ----------

const showBar = $('show-bar');
ext.storage.sync.get('showBar').then(({ showBar: on }) => {
  showBar.checked = on !== false;
});
showBar.addEventListener('change', () => ext.storage.sync.set({ showBar: showBar.checked }));

// The 🐞 button in the bar, under "If it stops working". Off until it's needed.
const showDebug = $('show-debug');
ext.storage.sync.get('showDebug').then(({ showDebug: on }) => {
  showDebug.checked = on === true;
});
showDebug.addEventListener('change', () => ext.storage.sync.set({ showDebug: showDebug.checked }));

// ---------- this tab: the same buttons as the page's floating bar ----------
// The extension's page script answers in the AI chat sites only, so elsewhere this stays hidden.

const page = $('page');
const deleteBtn = $('act-delete');
const buttons = Object.fromEntries([...document.querySelectorAll('.act')].map((b) => [b.dataset.action, b]));
let tabId = null;
let state = null;
let deleteArmed = false;
let deleteTimer = 0;

async function ask(action) {
  if (tabId === null) return null;
  try {
    return (await ext.tabs.sendMessage(tabId, { gbd: 'popup', action })) ?? null;
  } catch {
    return null; // not a chat site, or the page hasn't loaded the extension (reload it)
  }
}

function disarm() {
  deleteArmed = false;
  clearTimeout(deleteTimer);
}

function showPage(next) {
  if (next && state && next.selected !== state.selected) disarm();
  state = next;
  page.hidden = !state;
  if (!state) return;

  const { mode, busy, active, selected } = state;
  const selecting = mode === 'select';
  $('page-site').textContent = state.site;
  let status = state.status;
  if (!active && !busy) status = 'Open your chat history on this page to delete chats.';
  else if (!status) status = 'Click Bulk delete, then pick the chats in the sidebar.';
  $('page-status').textContent = status;
  $('page-hint').hidden = !selecting || busy;
  $('changed').hidden = !state.changed;
  $('changed-title').textContent = `${state.site} changed its page`;

  buttons.select.hidden = !active || selecting || busy;
  // Select all asks first when some chats are pinned or starred on the site (state.asking).
  const { asking } = state;
  for (const action of ['selectAll', 'loadAll', 'clear', 'delete', 'done']) buttons[action].hidden = !selecting || busy || !!asking;
  for (const action of ['selectEvery', 'selectUnpinned', 'cancelAsk']) buttons[action].hidden = !asking || busy;
  if (asking) {
    buttons.selectEvery.textContent = `All ${asking.total}`;
    buttons.selectUnpinned.textContent = `All but the ${asking.pinned} pinned`;
  }
  buttons.stop.hidden = !busy;
  deleteBtn.disabled = !selected;
  deleteBtn.textContent = deleteArmed ? `Confirm: delete ${selected}?` : `Delete ${selected}`;
  deleteBtn.classList.toggle('armed', deleteArmed);
}

for (const [action, button] of Object.entries(buttons)) {
  button.addEventListener('click', async () => {
    // Deleting takes a second click, as in the bar.
    if (action === 'delete' && !deleteArmed) {
      deleteArmed = true;
      clearTimeout(deleteTimer);
      deleteTimer = setTimeout(() => {
        disarm();
        showPage(state);
      }, 4000);
      showPage(state);
      return;
    }
    if (action === 'delete') disarm();
    showPage(await ask(action));
  });
}

// The page builds the debug info; the popup copies it, since it's the popup that has the focus.
const copyDebug = $('copy-debug');
let copyTimer = 0;
copyDebug.addEventListener('click', async () => {
  copyDebug.disabled = true;
  const reply = await ask('debug');
  let label = 'Copy debug info';
  if (reply?.debug) {
    try {
      await navigator.clipboard.writeText(reply.debug);
      label = 'Copied ✓';
    } catch {
      label = "Couldn't copy, try again";
    }
  } else {
    label = 'Reload the page, then try again';
  }
  copyDebug.disabled = false;
  copyDebug.textContent = label;
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => { copyDebug.textContent = 'Copy debug info'; }, 4000);
});

ext.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
  tabId = tab?.id ?? null;
  showPage(await ask());
  // Keep up with the page: selections made there, and the progress of a run.
  setInterval(async () => showPage(await ask()), 500);
});

// Support, website and X buttons. While a link is null its button shows "Coming soon".
const LINKS = {
  donate: 'https://nikma.xyz/donate/',
  website: 'https://nikma.xyz',
  contact: 'https://x.com/xnikma',
};

for (const [id, url] of Object.entries(LINKS)) {
  const link = document.getElementById(id);
  if (url) {
    link.href = url;
    continue;
  }
  link.classList.add('soon');
  link.setAttribute('aria-disabled', 'true');
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = 'Coming soon';
  link.append(badge);
}
