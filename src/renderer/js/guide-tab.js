/**
 * Admin setup guide tab.
 *
 * The tab is hidden from the tab bar unless the setup checks suggest the
 * system isn't set up (no hostname, or DNS not pointing at Cloudflare). It can
 * always be opened from the help button or links, after which it stays
 * visible for the rest of the session.
 *
 * Steps are the <article class="guide-step"> elements in index.html, so new
 * instructions only need markup: data-step (id) and data-title (nav label).
 */

const GUIDE_PROGRESS_KEY = 'guideProgress';

let guideSteps = [];
let currentGuideStep = null;
let guideRevealed = false;

function initGuideTab() {
  guideSteps = [...document.querySelectorAll('#guide-tab .guide-step')].map(article => ({
    id: article.dataset.step,
    title: article.dataset.title || article.querySelector('h3')?.textContent || article.dataset.step,
    article
  }));

  const list = document.getElementById('guide-step-list');
  list.replaceChildren(...guideSteps.map((step, index) => {
    const button = el('button', { attrs: { type: 'button', 'data-step': step.id } }, [
      el('span', { className: 'step', text: String(index + 1) }),
      el('span', { className: 'step-title', text: step.title })
    ]);
    button.addEventListener('click', () => showGuideStep(step.id));
    return el('li', {}, [button]);
  }));

  document.getElementById('guide-prev').addEventListener('click', () => moveGuideStep(-1));
  document.getElementById('guide-next').addEventListener('click', () => moveGuideStep(1));
  document.getElementById('guide-step-done').addEventListener('change', (e) => {
    setStepDone(currentGuideStep, e.target.checked);
  });

  // Links anywhere in the page: data-open-guide="<step id>" and data-run-checks
  document.addEventListener('click', (event) => {
    const guideLink = event.target.closest('[data-open-guide]');
    if (guideLink) {
      openGuide(guideLink.dataset.openGuide || undefined);
      return;
    }
    if (event.target.closest('[data-run-checks]')) {
      openPrecheckHelper({ page: 'checks' });
      runPrechecks();
    }
  });

  // Resume at the first step not yet marked done
  const done = loadGuideProgress();
  const firstOpen = guideSteps.find(step => !done.includes(step.id)) || guideSteps[0];
  showGuideStep(firstOpen.id);
}

/**
 * Open the guide tab, optionally at a specific step.
 * @param {string} [stepId]
 */
function openGuide(stepId) {
  guideRevealed = true;
  document.getElementById('guide-tab-btn').hidden = false;
  closeAllModals();
  showTab('guide');
  if (stepId) showGuideStep(stepId);
}

/**
 * Show/hide the tab based on whether setup looks incomplete.
 * @param {boolean} needed
 */
function setGuideAvailable(needed) {
  document.getElementById('guide-tab-btn').hidden = isTeleport() || !(needed || guideRevealed);
}

function showGuideStep(stepId) {
  const index = guideSteps.findIndex(step => step.id === stepId);
  if (index === -1) return;
  currentGuideStep = stepId;

  guideSteps.forEach(step => { step.article.hidden = step.id !== stepId; });
  renderGuideNav();

  document.getElementById('guide-prev').disabled = index === 0;
  const next = document.getElementById('guide-next');
  next.textContent = index === guideSteps.length - 1 ? 'Finish' : 'Next';

  document.getElementById('guide-step-done').checked = loadGuideProgress().includes(stepId);
}

function moveGuideStep(delta) {
  const index = guideSteps.findIndex(step => step.id === currentGuideStep);
  const nextIndex = index + delta;

  if (nextIndex >= guideSteps.length) {
    // "Finish": mark the last step done and go back to connecting
    setStepDone(currentGuideStep, true);
    showTab('connection');
    return;
  }
  if (nextIndex < 0) return;

  // Moving forward counts as finishing the current step
  if (delta > 0) setStepDone(currentGuideStep, true);
  showGuideStep(guideSteps[nextIndex].id);
}

function renderGuideNav() {
  const done = loadGuideProgress();
  document.querySelectorAll('#guide-step-list button').forEach((button, index) => {
    const id = button.dataset.step;
    const isDone = done.includes(id);
    button.classList.toggle('active', id === currentGuideStep);
    button.classList.toggle('done', isDone);
    button.querySelector('.step').replaceChildren(isDone ? icon('check') : document.createTextNode(String(index + 1)));
    button.setAttribute('aria-current', id === currentGuideStep ? 'step' : 'false');
  });

  const count = guideSteps.filter(step => done.includes(step.id)).length;
  document.getElementById('guide-progress').textContent = `${count} of ${guideSteps.length} done`;
}

function loadGuideProgress() {
  try {
    const value = JSON.parse(localStorage.getItem(GUIDE_PROGRESS_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function setStepDone(stepId, isDone) {
  const done = new Set(loadGuideProgress());
  if (isDone) done.add(stepId); else done.delete(stepId);
  localStorage.setItem(GUIDE_PROGRESS_KEY, JSON.stringify([...done]));
  document.getElementById('guide-step-done').checked = done.has(currentGuideStep);
  renderGuideNav();
}
