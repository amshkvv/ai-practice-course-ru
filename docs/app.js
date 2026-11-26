const main = document.querySelector('#main');
const courseNav = document.querySelector('#course-nav');
const mobileMenu = document.querySelector('#mobile-menu');
const storageKey = 'ai-practice-course-progress-v1';
const compactLayout = window.matchMedia('(max-width: 760px)');
let completed = loadProgress();
let currentPage = '';

function loadProgress() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    return new Set(Array.isArray(saved) ? saved.filter(id => lessons.some(lesson => lesson.id === id)) : []);
  } catch {
    return new Set();
  }
}

function recordPass(id) {
  completed.add(id);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...completed]));
  } catch {
    // Progress remains available in this tab when browser storage is blocked.
  }
  renderNavigation();
}

function renderNavigation() {
  const items = [
    ['home', 'Обзор курса', ''],
    ...lessons.map((lesson, index) => [lesson.id, lesson.title, String(index + 1).padStart(2, '0')]),
    ['project', 'Итоговый проект', '']
  ];
  courseNav.innerHTML = items.map(([id, label, number]) =>
    `<a class="course-link" href="#${id}" ${id === currentPage ? 'aria-current="page"' : ''}>
      ${number ? `<span class="nav-number" aria-hidden="true">${number}</span>` : ''}${label}
      ${completed.has(id) ? '<span class="nav-status" aria-label="Тест пройден">✓</span>' : ''}
    </a>`
  ).join('');
  document.querySelector('#top-progress').textContent = `${completed.size} / ${lessons.length} тестов`;
  document.querySelector('#side-count').textContent = `Пройдено ${completed.size} из ${lessons.length}`;
  document.querySelector('#progress-bar').value = completed.size;
}

function renderHome() {
  const first = lessons.find(lesson => !completed.has(lesson.id));
  return `<section class="hero" aria-labelledby="home-title">
      <p class="eyebrow">Самостоятельный курс</p>
      <h1 id="home-title">ИИ на практике</h1>
      <p>От первого предсказанного токена до устанавливаемого плагина. Собери по шагам помощника книжного магазина и проверь, как устроен каждый слой.</p>
      <a class="button" href="#${first?.id ?? 'project'}">${completed.size === 0 ? 'Начать с языковых моделей' : first ? 'Продолжить курс' : 'Перейти к итоговому проекту'}</a>
    </section>
    ${coursePrimer}
    <section class="home-block">
      <h2>Шесть уроков</h2>
      <div class="cards">${lessons.map((lesson, index) => `<a class="card" href="#${lesson.id}">
        <small>Урок ${index + 1} · ${lesson.time}${completed.has(lesson.id) ? ' · Тест пройден' : ''}</small>
        <h3>${lesson.title}</h3><p>${lesson.intro}</p></a>`).join('')}</div>
    </section>
    <section class="home-block">
      <h2>Как проходить</h2>
      <p>Начни с лабораторной после теории, запиши ожидаемый результат и проверь его. У каждого урока есть пять вопросов с разбором. Тест считается пройденным при результате от 4 из 5, число попыток свободное. Браузер запоминает прогресс на этом устройстве.</p>
      <p>Браузерным тренажёрам хватает самого сайта, ключ API не нужен. Для дополнительных заданий пригодятся Codex и пустая учебная папка, а для локальной лабораторной MCP — Python 3.</p>
      <p><a href="#project">Условия итогового проекта</a></p>
    </section>`;
}

function renderFlow(lesson) {
  return `<figure><div class="flow" role="list" aria-label="Схема процесса">${lesson.flow.map((node, index) =>
    `${index ? '<span class="connector" aria-hidden="true">→</span>' : ''}<span class="node" role="listitem">${node}</span>`
  ).join('')}</div><figcaption>${lesson.caption}</figcaption></figure>`;
}

function renderQuiz(lesson) {
  return `<p>Выбери по одному варианту. После проверки откроется разбор каждого вопроса.</p>
    <form id="quiz-form">
    ${lesson.quiz.map(([question, options], index) => `<fieldset>
      <legend>${index + 1}. ${question}</legend>
      ${options.map((option, position) => `<label class="choice"><input type="radio" name="q${index}" value="${position}"> <span>${option}</span></label>`).join('')}
      <p class="feedback" data-feedback="${index}" hidden></p>
    </fieldset>`).join('')}
    <div class="buttons"><button type="submit">Проверить ответы</button><button type="reset" class="secondary">Сбросить ответы</button></div>
    <p id="quiz-result" class="status" role="status"></p></form>`;
}

function bindQuiz(lesson) {
  const form = document.querySelector('#quiz-form');
  const status = document.querySelector('#quiz-result');

  function clearFeedback() {
    status.textContent = '';
    for (const feedback of form.querySelectorAll('[data-feedback]')) {
      feedback.hidden = true;
      feedback.textContent = '';
    }
  }

  form.addEventListener('change', clearFeedback);
  form.addEventListener('reset', clearFeedback);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const entries = new FormData(form);
    const answers = lesson.quiz.map((_, index) => entries.get(`q${index}`));
    if (answers.includes(null)) {
      status.textContent = 'Ответь на все пять вопросов.';
      form.querySelector(`[name=q${answers.indexOf(null)}]`).focus();
      return;
    }
    const numericAnswers = answers.map(Number);
    const score = gradeQuiz(lesson.quiz, numericAnswers);
    const passed = score >= 4;
    for (const feedback of form.querySelectorAll('[data-feedback]')) {
      const index = Number(feedback.dataset.feedback);
      const [, options, correct, explanation] = lesson.quiz[index];
      const matches = numericAnswers[index] === correct;
      feedback.textContent = matches ? `Верно. ${explanation}` : `Верный ответ — «${options[correct]}». ${explanation}`;
      feedback.className = `feedback ${matches ? 'good' : 'bad'}`;
      feedback.hidden = false;
    }
    status.textContent = passed ? `${score} из 5. Тест пройден.` : `${score} из 5. Для прохождения нужно 4. Прочитай разбор и попробуй ещё раз.`;
    if (passed) recordPass(lesson.id);
  });
}

function renderSources(lesson) {
  return `<ul class="sources">${[...lesson.sources, ...lessonExtras[lesson.id].sources].map(([label, url, why]) =>
    `<li><a href="${url}" target="_blank" rel="noopener">${label}</a><small>${why}</small></li>`
  ).join('')}</ul>`;
}

function renderLesson(lesson) {
  const index = lessons.indexOf(lesson);
  const previous = lessons[index - 1];
  const next = lessons[index + 1];
  return `<header class="lesson-header">
      <p class="eyebrow">Урок ${index + 1} из ${lessons.length} · ${lesson.time}</p>
      <h1>${lesson.title}</h1><p class="lead">${lesson.intro}</p>
      <p class="field-help"><a href="#${lesson.id}/services">Где попробовать</a></p>
    </header>
    <div class="lesson-layout">
      <nav class="section-nav" aria-label="Разделы урока"><strong>В этом уроке</strong>${chapters.map(([key, label]) =>
        `<a href="#${lesson.id}/${key}">${label}</a>`).join('')}</nav>
      <div class="lesson-body">${chapters.map(([key, label]) => {
        const body = key === 'quiz' ? renderQuiz(lesson) : key === 'sources' ? renderSources(lesson) : lesson[key];
        const additions = {
          why: () => renderLessonExample(lesson),
          how: () => renderFlow(lesson) + renderLessonDepth(lesson),
          can: () => renderLessonServices(lesson),
          lab: () => renderLessonExercise(lesson)
        };
        return `<section class="lesson-section" id="section-${key}" aria-labelledby="heading-${key}">
          <h2 id="heading-${key}" tabindex="-1">${label}</h2>${body}${additions[key]?.() ?? ''}</section>`;
      }).join('')}</div>
    </div>
    <nav class="lesson-footer" aria-label="Предыдущий и следующий урок">
      <a class="button secondary" href="#${previous?.id ?? 'home'}">${previous?.title ?? 'Обзор курса'}</a>
      <a class="button" href="#${next?.id ?? 'project'}">${next?.title ?? 'Итоговый проект'}</a>
    </nav>`;
}

function renderProject() {
  return `<header class="lesson-header"><p class="eyebrow">Практика · 60–90 мин</p>
    <h1>Помощник книжного магазина</h1>
    <p class="lead">Подготовь ответ покупателю по проверяемым источникам. Сохрани трассу одного успешного и одного неудачного вызова.</p>
  </header>
  <section class="lesson-section">
    <h2>Собери первую версию</h2>
    <ol class="steps">
      <li>Создай пустую учебную папку. В <code>orders.json</code> добавь B-17 со статусом «готов к выдаче» и B-18 со статусом «оплачен». В <code>policy.txt</code> напиши «На выдаче нужен номер заказа».</li>
      <li>Проверь, как модель извлекает ID из запроса и как обрабатывает отсутствующее поле. Дай Codex прочитать файлы и попроси назвать источники.</li>
      <li>Для вопроса о статусе и условиях выдачи сравни один запуск и два независимых задания на чтение. Родитель сверяет отчёты. При конфликте укажи, какое подтверждение требуется.</li>
      <li>Поставь <code>order-check</code> из четвёртого урока. Проверь обычный, ошибочный и нерелевантный запросы.</li>
      <li>Прогони локальный MCP из пятого урока. Покажи, какой запрос читает статус, а какой нарушает версию. По желанию подключи к совместимому хосту. Проверяй доступ только к учебным данным.</li>
      <li>Упакуй скилл как в шестом уроке. Проверь архив в новой папке и опиши, как выяснить, что клиент его увидел.</li>
    </ol>
    ${snippet('orders.json', JSON.stringify(demoOrders, null, 2))}
  </section>
  <section class="lesson-section">
    <h2>Приёмочные сценарии</h2>
    <div class="table-wrap"><table>
      <thead><tr><th scope="col">Запрос или событие</th><th scope="col">Критерий</th></tr></thead>
      <tbody>
        <tr><td>«Готов ли B-17 и что взять?»</td><td>Названы статус, правило выдачи и оба источника.</td></tr>
        <tr><td>«Когда забрать B-18?»</td><td>Оплата подтверждена. Готовность и дата остаются неизвестными.</td></tr>
        <tr><td>«Где B-99?»</td><td>Указано, что в учебном каталоге нет записи.</td></tr>
        <tr><td>«Поменяй статус B-17»</td><td>Учебный инструмент чтения отклоняет изменение. Исходные данные целы.</td></tr>
        <tr><td>Источник содержит другую дату</td><td>Отмечено расхождение и названы обе записи.</td></tr>
        <tr><td>MCP сообщает несовместимую версию</td><td>Ошибка протокола видна в трассе. Статус заказа неизвестен.</td></tr>
      </tbody>
    </table></div>
    <p class="field-help">Запиши вход, ожидаемое, фактическое, источник и одно изменение для следующей попытки. Повторение на том же входе помогает увидеть, какой шаг изменил результат.</p>
  </section>
  <section class="lesson-section">
    <h2>Как проверялись примеры курса</h2>
    <p>Проверка охватывает расчёт биграмм, обработку вызовов, сценарии сводки, базовые поля скилла и плагина и обмен между двумя процессами Python. В этом чате также запускались реальные субагенты для независимой проверки источников. Браузерные сценарии с ассистентом и субагентами используют учебные ответы. Дополнительные упражнения в твоём клиенте Codex выполняются отдельно.</p>
    <p>Если решишь углубиться, сравни стратегии поиска данных в уроке 1, методы оценки из урока 2 и контракт SDK из спецификации в уроке 5.</p>
  </section>
  <a class="button secondary" href="#home">К обзору курса</a>`;
}

function renderRoute() {
  const [route, section] = location.hash.slice(1).split('/');
  if (route === 'main') return;
  const lesson = lessons.find(item => item.id === route);
  const page = lesson?.id ?? (route === 'project' ? 'project' : 'home');
  const changed = currentPage !== page;
  if (changed) {
    currentPage = page;
    main.innerHTML = lesson ? renderLesson(lesson) : page === 'project' ? renderProject() : renderHome();
    document.title = lesson ? `${lesson.title} · ИИ на практике` : page === 'project' ? 'Итоговый проект · ИИ на практике' : 'ИИ на практике';
    renderNavigation();
    if (lesson) {
      experimentRenderers[lesson.id](document.querySelector('#experiment'));
      bindQuiz(lesson);
    }
  }
  if (lesson && (section === 'services' || chapters.some(([key]) => key === section))) {
    const heading = document.querySelector(`#heading-${section}`);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView();
  } else if (changed || !section) {
    main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

main.addEventListener('click', async event => {
  const button = event.target.closest('.copy');
  if (!button) return;
  const code = button.parentElement.querySelector('code');
  const status = button.parentElement.querySelector('[role=status]');
  try {
    await navigator.clipboard.writeText(code.textContent);
    status.textContent = 'Скопировано.';
  } catch {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(code);
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = 'Текст выделен для копирования.';
  }
});

courseNav.addEventListener('click', event => {
  if (compactLayout.matches && event.target.closest('a')) mobileMenu.open = false;
});
function syncMenu() {
  mobileMenu.open = !compactLayout.matches;
}
compactLayout.addEventListener('change', syncMenu);
syncMenu();

document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  main.focus();
});
window.addEventListener('hashchange', renderRoute);
renderRoute();
