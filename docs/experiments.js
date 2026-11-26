const demoOrders = { 'B-17': 'готов к выдаче', 'B-18': 'оплачен' };
const courseSkill = `---
name: order-check
description: "Проверяет статус заказа по ID в учебном orders.json. Используй для вопросов о статусе или готовности заказа."
---

# Проверка заказа

1. Выдели идентификатор заказа. Если его нет, попроси указать ID.
2. Прочитай orders.json в текущей рабочей папке. Работай только на чтение.
3. Сообщи ID и точный статус из файла. Укажи orders.json как источник.
4. Если файла или записи нет, сообщи «нет данных» и поясни, что отсутствует.
5. О готовности сообщай только при статусе «готов к выдаче».
`;
const pluginSchema = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const courseManifest = {
  $schema: pluginSchema,
  name: 'order-check-plugin',
  version: '1.0.0',
  description: 'Проверка статуса заказа на учебных данных.'
};

function tokenizeDemo(text) {
  return text.toLocaleLowerCase('ru').match(/[\p{L}\p{N}]+/gu) ?? [];
}

function trainBigrams(corpus) {
  const pairs = new Map();
  for (const line of corpus.split(/\r?\n/)) {
    const tokens = tokenizeDemo(line);
    for (let index = 1; index < tokens.length; index++) {
      const previous = tokens[index - 1];
      const next = tokens[index];
      if (!pairs.has(previous)) pairs.set(previous, new Map());
      const counts = pairs.get(previous);
      counts.set(next, (counts.get(next) ?? 0) + 1);
    }
  }
  return pairs;
}

function predictNext(pairs, prefix, temperature) {
  const previous = tokenizeDemo(prefix).at(-1);
  const counts = pairs.get(previous);
  if (!counts) return [];
  const weighted = [...counts].map(([token, count]) => ({ token, count, weight: count ** (1 / temperature) }));
  const total = weighted.reduce((sum, item) => sum + item.weight, 0);
  return weighted.sort((first, second) => second.count - first.count)
    .map(({ token, count, weight }) => ({ token, count, probability: weight / total }));
}

function parseJson(text) {
  try {
    return { value: JSON.parse(text), valid: true };
  } catch {
    return { valid: false };
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function assistantRun(name, argumentText, outage) {
  const call_id = 'call_demo_01';
  const call = { type: 'function_call', call_id, name, arguments: argumentText };
  const parsed = parseJson(argumentText);
  const args = parsed.value;
  let data;
  let final;
  if (name !== 'get_order_status') {
    data = { error: 'forbidden' };
    final = 'Это действие недоступно.';
  } else if (!isObject(args) || Object.keys(args).length !== 1 || typeof args.order_id !== 'string' || !/^B-\d{2}$/.test(args.order_id)) {
    data = { error: 'invalid_arguments' };
    final = 'Нужен номер заказа в формате B-17.';
  } else if (outage) {
    data = { error: 'unavailable' };
    final = 'Каталог временно недоступен. Статус пока неизвестен.';
  } else if (!Object.hasOwn(demoOrders, args.order_id)) {
    data = { error: 'not_found' };
    final = 'Заказ не найден.';
  } else {
    data = { order_id: args.order_id, status: demoOrders[args.order_id] };
    final = `Заказ ${data.order_id}: ${data.status}.`;
  }
  return { call, result: { type: 'function_call_output', call_id, output: JSON.stringify(data) }, final };
}

function delegationRun(scenario, strategy) {
  const reports = {
    independent: ['Каталог: B-17 готов к выдаче.', 'Правила: на выдаче нужен номер заказа.'],
    conflict: ['Каталог: дата выдачи B-17 — 12 марта.', 'Сводка выдачи: дата выдачи B-17 — 13 марта.'],
    timeout: ['Каталог: B-17 готов к выдаче.', 'Правила: отчёт не получен к сроку.']
  }[scenario];
  let summary;
  if (strategy === 'first') {
    summary = 'В сводку попал только первый отчёт. Второй источник не учтён.';
  } else if (scenario === 'conflict') {
    summary = 'Источники расходятся: 12 и 13 марта. Сверь версии записей, прежде чем назвать дату.';
  } else if (scenario === 'timeout') {
    summary = 'B-17 готов к выдаче. Правило выдачи пока не подтверждено.';
  } else {
    summary = 'B-17 готов к выдаче. Возьми с собой номер заказа.';
  }
  return { reports, summary };
}

function examineSkill(source, request, directory = 'order-check') {
  const problems = [];
  const block = source.trimStart().match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/);
  if (!block) return { problems: ['Нужны метаданные между двумя строками --- и инструкция ниже.'] };
  const name = block[1].match(/^name:[ \t]*(.+)$/m)?.[1].trim();
  const description = block[1].match(/^description:[ \t]*(.+)$/m)?.[1].trim().replace(/^["']|["']$/g, '').trim();
  if (name !== directory) problems.push(`Имя должно совпадать с папкой ${directory}.`);
  if (!description) problems.push('Добавь непустое описание применимости.');
  if (!block[2].trim()) problems.push('Добавь инструкцию ниже метаданных.');
  const match = /статус|заказ|выдач/iu.test(request);
  return { problems, match };
}

const mcpVersion = '2026-07-28';
const mcpPrefix = 'io.modelcontextprotocol/';
const mcpTool = {
  name: 'lookup_order',
  description: 'Return the status of a demo bookstore order.',
  inputSchema: {
    type: 'object',
    properties: { order_id: { type: 'string' } },
    required: ['order_id'],
    additionalProperties: false
  }
};

function mcpExchange(method, version, argumentText, id) {
  const request = {
    jsonrpc: '2.0', id, method,
    params: { _meta: {
      [mcpPrefix + 'protocolVersion']: version,
      [mcpPrefix + 'clientCapabilities']: {},
      [mcpPrefix + 'clientInfo']: { name: 'lab-client', version: '1.0.0' }
    } }
  };
  if (method === 'tools/call') {
    request.params.name = mcpTool.name;
    const args = parseJson(argumentText);
    if (!args.valid) return { localError: 'Клиент не отправил вызов. Аргументы содержат некорректный JSON.' };
    request.params.arguments = args.value;
  }
  const response = { jsonrpc: '2.0', id };
  if (version !== mcpVersion) {
    response.error = { code: -32022, message: 'Unsupported protocol version', data: { supported: [mcpVersion], requested: version } };
    return { request, response };
  }
  const cache = { ttlMs: 0, cacheScope: 'private' };
  let result;
  if (method === 'server/discover') {
    result = { supportedVersions: [mcpVersion], capabilities: { tools: {} }, ...cache };
  } else if (method === 'tools/list') {
    result = { tools: [mcpTool], ...cache };
  } else {
    const args = request.params.arguments;
    if (!isObject(args)) {
      response.error = { code: -32602, message: 'Arguments must be an object' };
      return { request, response };
    }
    let message;
    let isError = true;
    if (Object.keys(args).length !== 1 || typeof args.order_id !== 'string') {
      message = 'Expected exactly one string argument: order_id';
    } else if (!Object.hasOwn(demoOrders, args.order_id)) {
      message = 'Order not found';
    } else {
      message = `${args.order_id}: ${demoOrders[args.order_id]}`;
      isError = false;
    }
    result = { content: [{ type: 'text', text: message }], isError };
  }
  response.result = {
    resultType: 'complete', ...result,
    _meta: { [mcpPrefix + 'serverInfo']: { name: 'orders-lab', version: '1.0.0' } }
  };
  return { request, response };
}

function examinePlugin(source, skill, mcp, authorized) {
  const parsed = parseJson(source);
  const manifest = parsed.value;
  const problems = [];
  if (!isObject(manifest)) problems.push('В корне ожидается корректный объект JSON.');
  else {
    if (manifest.$schema !== pluginSchema) problems.push('Выбери URL схемы Agent Plugins 1.0.0.');
    if (typeof manifest.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.name)) {
      problems.push('Проверь имя. В учебном примере используй строчные латинские буквы, цифры и одиночные дефисы.');
    }
    if (Object.hasOwn(manifest, 'skills')) problems.push('В переносимом формате ищи skills/ в дереве пакета. Удали верхнеуровневое поле skills.');
  }
  if (!skill && !mcp) problems.push('В учебном пакете нет компонентов для обнаружения.');
  let integration = 'MCP-сервер не объявлен.';
  if (mcp) integration = authorized ? 'В учебном сценарии сервис доступен.' : 'В учебном сценарии сервис ждёт авторизацию.';
  return { problems, integration };
}

function gradeQuiz(questions, answers) {
  return questions.reduce((score, question, index) => score + Number(answers[index] === question[2]), 0);
}

function writeOutput(panel, value) {
  panel.querySelector('.output').textContent = value;
}

const experimentRenderers = {
  models(panel) {
    const corpus = 'статус готов\nстатус готов\nстатус готов\nстатус ожидается';
    panel.innerHTML = `<h3>Модель соседних слов</h3>
      <label class="control"><span>Обучающие примеры</span><textarea name="corpus" rows="4" maxlength="8000">${corpus}</textarea></label>
      <div class="controls">
        <label class="control"><span>Контекст · используется последнее слово</span><input name="prefix" type="text" value="статус" maxlength="150"></label>
        <label class="control"><span>Температура <output name="temp-value">1,0</output></span><input name="temp" type="range" min=".5" max="2" step=".1" value="1"></label>
      </div>
      <div class="buttons"><button type="button" data-action="train">Обучить</button><button class="secondary" type="button" data-action="sample">Выбрать токен</button></div>
      <ul class="bars" aria-label="Распределение"></ul><p class="field-help" data-lab-status role="status"></p>`;
    const corpusInput = panel.querySelector('[name=corpus]');
    const prefix = panel.querySelector('[name=prefix]');
    const temperature = panel.querySelector('[name=temp]');
    const status = panel.querySelector('[data-lab-status]');
    const sample = panel.querySelector('[data-action=sample]');
    let pairs = trainBigrams(corpus);
    let trainedCorpus = corpus;
    let distribution = [];
    function show() {
      const value = Number(temperature.value);
      panel.querySelector('output').textContent = value.toLocaleString('ru', { minimumFractionDigits: 1 });
      distribution = predictNext(pairs, prefix.value, value);
      panel.querySelector('.bars').innerHTML = distribution.map(item => {
        const percent = item.probability * 100;
        return `<li class="bar-row"><code>${escapeHtml(item.token)}</code>
          <span class="bar-track" aria-hidden="true"><span class="bar-fill" style="display:block;width:${percent}%"></span></span>
          <span title="Число наблюдений: ${item.count}">${percent.toLocaleString('ru', { maximumFractionDigits: 1 })}%</span></li>`;
      }).join('');
      sample.disabled = !distribution.length;
      if (corpusInput.value !== trainedCorpus) status.textContent = 'Корпус изменён. Нажми «Обучить», чтобы пересчитать частоты.';
      else if (!distribution.length) status.textContent = 'В обучающих примерах нет продолжений для этого контекста.';
      else status.textContent = `Наблюдений для контекста: ${distribution.reduce((sum, item) => sum + item.count, 0)}.`;
    }
    panel.querySelector('[data-action=train]').addEventListener('click', () => {
      trainedCorpus = corpusInput.value;
      pairs = trainBigrams(trainedCorpus);
      show();
    });
    for (const input of [corpusInput, prefix, temperature]) input.addEventListener('input', show);
    sample.addEventListener('click', () => {
      let draw = Math.random();
      const picked = distribution.find(item => (draw -= item.probability) < 0) ?? distribution.at(-1);
      status.textContent = `Выбранный токен: ${picked.token}.`;
    });
    show();
  },
  assistants(panel) {
    panel.innerHTML = `<h3>Трасса вызова инструмента</h3>
      <label class="control"><span>Имя инструмента в предложении модели</span><select name="tool"><option value="get_order_status">get_order_status · чтение</option><option value="set_order_status">set_order_status · запись</option></select></label>
      <label class="control"><span>Аргументы JSON</span><textarea name="args" rows="2" maxlength="1000">{"order_id":"B-17"}</textarea></label>
      <label class="choice"><input type="checkbox" name="outage"> Каталог временно недоступен</label>
      <button type="button">Запустить вызов</button><pre class="output" role="status">Здесь появится трасса.</pre>`;
    panel.querySelector('button').addEventListener('click', () => {
      const run = assistantRun(panel.querySelector('[name=tool]').value, panel.querySelector('[name=args]').value, panel.querySelector('[name=outage]').checked);
      writeOutput(panel, `1. Предложение модели\n${JSON.stringify(run.call, null, 2)}\n\n2. Результат от хоста\n${JSON.stringify(run.result, null, 2)}\n\n3. Ответ покупателю\n${run.final}`);
    });
  },
  subagents(panel) {
    panel.innerHTML = `<h3>Сводка двух отчётов</h3>
      <div class="controls">
        <label class="control"><span>Что произошло</span><select name="scenario"><option value="independent">Независимые источники</option><option value="conflict">Даты расходятся</option><option value="timeout">Один агент не ответил</option></select></label>
        <label class="control"><span>Как собрать итог</span><select name="strategy"><option value="verify">Сверить оба источника</option><option value="first">Взять первый отчёт</option></select></label>
      </div>
      <button type="button">Собрать отчёты</button><pre class="output" role="status">Здесь появятся отчёты и сводка.</pre>`;
    panel.querySelector('button').addEventListener('click', () => {
      const { reports, summary } = delegationRun(panel.querySelector('[name=scenario]').value, panel.querySelector('[name=strategy]').value);
      writeOutput(panel, `Субагент 1 · ${reports[0]}\nСубагент 2 · ${reports[1]}\n\nОсновной агент · ${summary}`);
    });
  },
  skills(panel) {
    panel.innerHTML = `<h3>Редактор SKILL.md</h3>
      <label class="control"><span>Текст запроса</span><input name="request" type="text" value="Проверь статус заказа B-17" maxlength="250"></label>
      <label class="control"><span>Файл в папке order-check</span><textarea name="skill" rows="11" maxlength="8000">${escapeHtml(courseSkill)}</textarea></label>
      <button type="button">Проверить скилл</button><pre class="output" role="status">Здесь появится результат проверки.</pre>`;
    panel.querySelector('button').addEventListener('click', () => {
      const { problems, match } = examineSkill(panel.querySelector('[name=skill]').value, panel.querySelector('[name=request]').value);
      const result = problems.length ? problems.join('\n') : `Базовые поля на месте.\nЗапрос ${match ? 'подходит по учебным правилам.' : 'лежит за пределами процедуры.'}`;
      writeOutput(panel, result);
    });
  },
  mcp(panel) {
    panel.innerHTML = `<h3>Обмен JSON-RPC</h3>
      <div class="controls">
        <label class="control"><span>Метод</span><select name="method"><option>server/discover</option><option>tools/list</option><option>tools/call</option></select></label>
        <label class="control"><span>Версия в запросе</span><input type="text" name="version" value="${mcpVersion}" maxlength="30"></label>
      </div>
      <label class="control" data-mcp-args hidden><span>Аргументы для tools/call</span><textarea name="args" rows="2" maxlength="1000">{"order_id":"B-17"}</textarea></label>
      <button type="button">Отправить запрос</button><pre class="output" role="status">Здесь появятся запрос и ответ.</pre>`;
    const method = panel.querySelector('[name=method]');
    let requestId = 0;
    method.addEventListener('change', () => {
      panel.querySelector('[data-mcp-args]').hidden = method.value !== 'tools/call';
    });
    panel.querySelector('button').addEventListener('click', () => {
      const { localError, request, response } = mcpExchange(method.value, panel.querySelector('[name=version]').value, panel.querySelector('[name=args]').value, ++requestId);
      writeOutput(panel, localError ?? `Запрос\n${JSON.stringify(request, null, 2)}\n\nОтвет\n${JSON.stringify(response, null, 2)}`);
    });
  },
  plugins(panel) {
    panel.innerHTML = `<h3>Состав пакета</h3>
      <label class="control"><span>Манифест plugin.json</span><textarea name="manifest" rows="7" maxlength="6000">${escapeHtml(JSON.stringify(courseManifest, null, 2))}</textarea></label>
      <label class="choice"><input type="checkbox" name="skill" checked> Включить skills/order-check/SKILL.md</label>
      <label class="choice"><input type="checkbox" name="mcp"> Объявить внешний сервис в mcp.json</label>
      <label class="choice"><input type="checkbox" name="authorized" disabled> Авторизация сервиса есть</label>
      <pre data-tree aria-label="Дерево файлов"></pre>
      <button type="button">Проверить пакет</button><pre class="output" role="status">Здесь появится результат проверки.</pre>`;
    const skill = panel.querySelector('[name=skill]');
    const mcp = panel.querySelector('[name=mcp]');
    const authorized = panel.querySelector('[name=authorized]');
    function showTree() {
      authorized.disabled = !mcp.checked;
      panel.querySelector('[data-tree]').textContent = ['order-check-plugin/', '  plugin.json',
        ...(skill.checked ? ['  skills/order-check/SKILL.md'] : []), ...(mcp.checked ? ['  mcp.json'] : [])].join('\n');
    }
    skill.addEventListener('change', showTree);
    mcp.addEventListener('change', showTree);
    panel.querySelector('button').addEventListener('click', () => {
      const { problems, integration } = examinePlugin(panel.querySelector('[name=manifest]').value, skill.checked, mcp.checked, authorized.checked);
      const format = problems.length ? problems.join('\n') : 'Учебная проверка состава пройдена.';
      writeOutput(panel, `${format}\n${integration}`);
    });
    showTree();
  }
};
