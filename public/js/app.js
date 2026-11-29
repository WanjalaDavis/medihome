document.querySelectorAll('.password-toggle').forEach(button => {
  button.addEventListener('click', () => {
    const input = button.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    button.innerHTML = show ? '<i class="bi bi-eye-slash"></i>' : '<i class="bi bi-eye"></i>';
  });
});
const toggle = document.getElementById('sidebarToggle');
if (toggle) toggle.addEventListener('click', () => document.getElementById('sidebar').classList.toggle('sidebar-open'));
const providerToggle = document.getElementById('providerSidebarToggle');
if (providerToggle) providerToggle.addEventListener('click', () => document.querySelector('.provider-sidebar')?.classList.toggle('is-open'));

const registerPassword = document.getElementById('register_password');
const confirmPassword = document.getElementById('confirm_password');
const strengthBar = document.getElementById('strengthBar');
const strengthText = document.getElementById('strengthText');
const matchHint = document.getElementById('matchHint');
function assessPassword(value) {
  let score = 0;
  if (value.length >= 10) score++;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score++;
  if (/\d/.test(value)) score++;
  if (/[^A-Za-z0-9]/.test(value)) score++;
  return score;
}
if (registerPassword) {
  registerPassword.addEventListener('input', () => {
    const score = assessPassword(registerPassword.value);
    strengthBar.style.width = (score * 25) + '%';
    strengthBar.dataset.level = score < 2 ? 'weak' : score < 4 ? 'medium' : 'strong';
    strengthText.textContent = !registerPassword.value ? 'Use 10+ characters with a mix of letters, numbers and symbols.' : ['Very weak password','Add uppercase letters and numbers','Good start — add a symbol','Strong password','Excellent password'][score];
    if (confirmPassword && confirmPassword.value) updateMatch();
  });
}
function updateMatch() {
  if (!confirmPassword || !matchHint) return;
  if (!confirmPassword.value) { matchHint.textContent = ''; return; }
  const match = confirmPassword.value === registerPassword.value;
  matchHint.textContent = match ? 'Passwords match.' : 'Passwords do not match yet.';
  matchHint.classList.toggle('match-ok', match);
  matchHint.classList.toggle('match-error', !match);
  confirmPassword.setCustomValidity(match ? '' : 'Passwords do not match.');
}
if (confirmPassword) confirmPassword.addEventListener('input', updateMatch);

// Shared portal sidebar controls
document.querySelectorAll('[data-portal-toggle]').forEach(button => { button.addEventListener('click', () => document.getElementById('portalSidebar')?.classList.toggle('is-open')); });
document.addEventListener('click', event => { const sidebar=document.getElementById('portalSidebar'); if(!sidebar||!sidebar.classList.contains('is-open'))return; if(event.target.closest('[data-portal-toggle]')||event.target.closest('#portalSidebar'))return; sidebar.classList.remove('is-open'); });
