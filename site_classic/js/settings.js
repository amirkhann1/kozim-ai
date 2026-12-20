/* Settings: doctor details, password, account deletion. */
(() => {
  const { h, api } = Iris;
  const field = (id, label, attrs, hint) => h('div', { class: 'field' }, h('label', { for: id }, label),
    h('input', { id, ...attrs, 'aria-describedby': hint ? `${id}-hint` : null }),
    hint ? h('small', { id: `${id}-hint`, class: 'hint' }, hint) : null);

  function section(title, text, fields, buttonLabel, onSubmit, danger = false) {
    const error = h('p', { class: 'form-error', role: 'alert' });
    const ok = h('p', { class: 'form-ok', role: 'status' });
    const button = h('button', { type: 'submit', class: danger ? 'btn btn-danger' : 'btn' }, buttonLabel);
    const form = h('form', { class: 'panel settings-section', novalidate: true },
      h('div', { class: 'panel-head' }, h('h2', {}, title)),
      h('div', { class: 'panel-body settings-body' }, text ? h('p', { class: 'muted' }, text) : null,
        h('div', { class: 'form-grid' }, fields), error, ok, h('div', { class: 'actions' }, button)));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      error.textContent = ''; ok.textContent = '';
      button.disabled = true;
      try { ok.textContent = (await onSubmit(form)) || ''; } catch (err) { error.textContent = err.message; }
      button.disabled = false;
    });
    return form;
  }
  const val = (form, id) => form.querySelector('#' + id).value;

  function settingsScreen() {
    const u = Iris.user;
    const st = u.settings || {};

    const doctor = section('Врач', 'Имя, специальность и клиника печатаются в подписанном заключении и PDF-отчёте.', [
      field('st-name', 'Имя и фамилия', { required: true, maxlength: 80, value: u.display_name, autocomplete: 'name' }),
      field('st-specialty', 'Специальность', { maxlength: 80, value: st.specialty || '' }),
      field('st-clinic', 'Клиника', { maxlength: 120, value: st.clinic || '' }),
    ], 'Сохранить', async form => {
      const name = val(form, 'st-name').trim();
      if (!name) throw new Error('Укажите имя');
      // the server overwrites every profile field it does not receive, so the others go back unchanged
      await api('/api/profile', { method: 'POST', body: {
        display_name: name, patient_name: u.patient_name, iin: u.iin, phone: u.phone, birth_date: u.birth_date, city: u.city } });
      Iris.user = (await api('/api/settings', { method: 'POST', body: {
        clinic: val(form, 'st-clinic'), specialty: val(form, 'st-specialty') } })).user;
      Iris.renderShell();
      return 'Сохранено';
    });

    const password = section('Пароль', 'После смены пароля Iris попросит войти заново.', [
      field('st-current', 'Текущий пароль', { type: 'password', autocomplete: 'current-password', required: true }),
      field('st-new', 'Новый пароль', { type: 'password', autocomplete: 'new-password', minlength: 10, required: true }, 'Не короче 10 символов'),
      field('st-repeat', 'Повторите новый пароль', { type: 'password', autocomplete: 'new-password', required: true }),
    ], 'Изменить пароль', async form => {
      if (val(form, 'st-new') !== val(form, 'st-repeat')) throw new Error('Пароли не совпадают');
      if (val(form, 'st-new').length < 10) throw new Error('Новый пароль должен быть не короче 10 символов');
      await api('/api/change-password', { method: 'POST', body: {
        current_password: val(form, 'st-current'), new_password: val(form, 'st-new') } });
      Iris.user = null;
      Iris.notice = 'Пароль изменён. Войдите с новым паролем.';
      Iris.go('/login', { replace: true });
      return '';
    });

    const remove = section('Удаление аккаунта',
      'Удалятся аккаунт, все пациенты, снимки и заключения на этом компьютере. Это нельзя отменить.', [
        field('st-del-email', 'Почта аккаунта', { type: 'email', autocomplete: 'off', required: true }),
        field('st-del-password', 'Пароль аккаунта', { type: 'password', autocomplete: 'current-password', required: true }),
        field('st-del-word', 'Слово для подтверждения', { autocomplete: 'off', required: true }, 'Введите УДАЛИТЬ'),
      ], 'Удалить аккаунт', async form => {
        await api('/api/delete-account', { method: 'POST', body: {
          email: val(form, 'st-del-email'), password: val(form, 'st-del-password'), confirmation: val(form, 'st-del-word') } });
        Iris.user = null;
        Iris.go('/register', { replace: true });
        return '';
      }, true);

    return h('section', { class: 'settings' },
      h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Настройки'), h('p', {}, u.email))),
      h('div', { class: 'settings-stack' }, doctor, password, remove));
  }

  Iris.route('/settings', settingsScreen);
})();
