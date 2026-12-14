const input = document.getElementById('nexusUrlInput');
const saveBtn = document.getElementById('saveUrlBtn');
const viewport = document.getElementById('viewport');

function isSafeHttpsUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

function renderWorkspace(url) {
  viewport.textContent = '';
  if (!url || !isSafeHttpsUrl(url)) {
    const box = document.createElement('div');
    box.className = 'setup';
    const h2 = document.createElement('h2');
    h2.textContent = 'Connect your NEXUS Workspace';
    const p = document.createElement('p');
    p.style.color = '#9aa3b2';
    p.style.lineHeight = '1.6';
    p.textContent =
      'Enter your deployed NEXUS web application URL above to load your private Command Centre on every new tab. Authentication happens directly inside your NEXUS session; no passwords or API keys are stored in this extension.';
    box.appendChild(h2);
    box.appendChild(p);
    viewport.appendChild(box);
    return;
  }

  const frame = document.createElement('iframe');
  frame.src = url;
  frame.title = 'NEXUS Personal Intelligence';
  viewport.appendChild(frame);
}

chrome.storage.local.get(['nexusAppUrl'], (result) => {
  const saved = result.nexusAppUrl || '';
  if (saved) input.value = saved;
  renderWorkspace(saved);
});

saveBtn.addEventListener('click', () => {
  const candidate = input.value.trim();
  if (!isSafeHttpsUrl(candidate)) return;
  chrome.storage.local.set({ nexusAppUrl: candidate }, () => {
    renderWorkspace(candidate);
  });
});
