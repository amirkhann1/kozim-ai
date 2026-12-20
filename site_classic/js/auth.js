/* Sign in and registration. Every account is a doctor account. */
(() => {
  const { h, link } = Iris;

  function field(id, label, input, hint) {
    return h('div', { class: 'field' },
      h('label', { for: id }, label),
      input,
      hint ? h('small', { id: id + '-hint', class: 'hint' }, hint) : null);
  }

  function authForm(title, fields, submitLabel, send, footer) {
    const error = h('p', { class: 'form-error', role: 'alert' });
    const button = h('button', { type: 'submit', class: 'btn btn-wide' }, submitLabel);
    const notice = Iris.notice ? h('p', { class: 'notice' }, Iris.notice) : null;
    Iris.notice = '';
    const form = h('form', {
      class: 'auth-form', novalidate: true,
      onsubmit: async e => {
        e.preventDefault();
        error.textContent = '';
        button.disabled = true;
        try {
          const res = await send(form);
          await Iris.signedIn(res.user);
          Iris.go('/patients', { replace: true });
        } catch (err) {
          error.textContent = err.message;
          button.disabled = false;
        }
      },
    }, fields, error, button);
    return h('section', { class: 'auth' },
      h('div', { class: 'auth-brand' }, 'Iris', h('span', {}, 'рабочее место врача')),
      h('h1', {}, title), notice, form, h('p', { class: 'auth-alt' }, footer));
  }

  const value = (form, id) => form.querySelector('#' + id).value;

  Iris.route('/login', () => authForm('Вход', [
    field('login-email', 'Электронная почта', h('input', { id: 'login-email', type: 'email', autocomplete: 'username', required: true })),
    field('login-password', 'Пароль', h('input', { id: 'login-password', type: 'password', autocomplete: 'current-password', required: true })),
  ], 'Войти', form => Iris.api('/api/login', { method: 'POST', body: {
    email: value(form, 'login-email'), password: value(form, 'login-password') } }),
  ['Нет аккаунта? ', link('/register', {}, 'Создать аккаунт')]), { open: true });

  Iris.route('/register', () => authForm('Новый аккаунт врача', [
    field('reg-name', 'Имя и фамилия', h('input', { id: 'reg-name', autocomplete: 'name', required: true, maxlength: 80 })),
    field('reg-email', 'Электронная почта', h('input', { id: 'reg-email', type: 'email', autocomplete: 'username', required: true })),
    field('reg-password', 'Пароль', h('input', { id: 'reg-password', type: 'password', autocomplete: 'new-password', required: true,
      minlength: 10, 'aria-describedby': 'reg-password-hint' }), 'Не короче 10 символов'),
  ], 'Создать аккаунт', form => Iris.api('/api/register', { method: 'POST', body: {
    display_name: value(form, 'reg-name'), email: value(form, 'reg-email'), password: value(form, 'reg-password'), role: 'doctor' } }),
  ['Уже есть аккаунт? ', link('/login', {}, 'Войти')]), { open: true });
})();
