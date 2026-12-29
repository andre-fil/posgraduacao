import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const PORTAL_URL = 'https://posgraduacao.femaf.com.br/';
const WHATSAPP_DISPLAY = '0800 878 5129';
const TETO = 60;

const AREA_LABELS = {
  educacao: 'Educação',
  'servico-social': 'Serviço Social',
  administracao: 'Administração',
  'ciencias-contabeis': 'Ciências Contábeis',
  saude: 'Saúde',
  tecnologia: 'Tecnologia',
};

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function field(label, value) {
  return `<div class="field"><span class="label">${escapeHtml(label)}</span><span class="value">${value}</span></div>`;
}

function list(items) {
  if (!items?.length) return '<p>Não informado.</p>';
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

function extractQuoted(block, key) {
  const match = block.match(new RegExp(`${key}:\\s*(?:\\n\\s*)?"([^"]+)"`));
  return match?.[1] ?? '';
}

function parsePriceBlock(source, exportName) {
  const match = source.match(
    new RegExp(
      `export const ${exportName}[\\s\\S]*?firstTwoMonths:\\s*"([^"]+)"[\\s\\S]*?original:\\s*"([^"]+)"[\\s\\S]*?punctuality:\\s*"([^"]+)"[\\s\\S]*?egress:\\s*"([^"]+)"`,
    ),
  );
  if (!match) {
    throw new Error(`Não encontrei os preços de ${exportName}`);
  }
  return {
    firstTwoMonths: match[1],
    original: match[2],
    punctuality: match[3],
    egress: match[4],
  };
}

function parseCommonBlocks(source) {
  const blocks = {};
  const names = ['commonEducacaoDocencia', 'commonMbaBase', 'commonTecnologiaBase'];
  for (const name of names) {
    if (name === 'commonTecnologiaBase') {
      blocks[name] = blocks.commonMbaBase ?? [];
      continue;
    }
    const match = source.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\] as const`));
    blocks[name] = match ? parseDisciplineItems(match[1], {}) : [];
  }
  return blocks;
}

function parseDisciplineItems(source, commonBlocks) {
  const items = [];
  const itemRe = /\.\.\.(\w+)|{\s*name:\s*"([^"]+)"(?:,\s*workload:\s*(\d+))?\s*,?\s*}/g;
  let match;
  while ((match = itemRe.exec(source))) {
    if (match[1]) {
      items.push(...(commonBlocks[match[1]] ?? []));
      continue;
    }
    items.push({
      name: match[2],
      workload: match[3] ? Number(match[3]) : null,
    });
  }
  return items;
}

function parseCourses(source, commonBlocks, prices) {
  const courses = [];
  const blocks = source.split(/\{\s*\n\s*slug:/).slice(1);
  for (const block of blocks) {
    const slug = extractQuoted(`slug:${block}`, 'slug') || block.match(/^\s*"([^"]+)"/)?.[1];
    const title = extractQuoted(block, 'title');
    if (!slug || !title) continue;
    const area = extractQuoted(block, 'area');
    const disciplinesMatch = block.match(/disciplines:\s*\[([\s\S]*?)\]/);
    const disciplines = disciplinesMatch
      ? parseDisciplineItems(disciplinesMatch[1], commonBlocks)
      : [];
    const workloads = disciplines.map((item) => item.workload).filter((value) => value != null);
    const hours = workloads.length === disciplines.length && disciplines.length
      ? workloads.reduce((total, value) => total + value, 0)
      : null;
    courses.push({
      slug,
      title,
      area,
      areaLabel: AREA_LABELS[area] ?? area,
      fullDescription: extractQuoted(block, 'fullDescription'),
      syllabus: extractQuoted(block, 'syllabus'),
      disciplines,
      hours,
      prices: /psicopedagogiaPrices/.test(block) ? prices.psicopedagogia : prices.default,
    });
  }
  return courses;
}

function loadCourses() {
  const pricesSource = readFileSync(join(ROOT, 'src', 'data', 'course-prices.ts'), 'utf8');
  const coursesSource = readFileSync(join(ROOT, 'src', 'data', 'courses.ts'), 'utf8');
  const newCoursesSource = readFileSync(join(ROOT, 'src', 'data', 'new-courses.ts'), 'utf8');
  const prices = {
    default: parsePriceBlock(pricesSource, 'defaultCoursePrices'),
    psicopedagogia: parsePriceBlock(pricesSource, 'psicopedagogiaPrices'),
  };
  const commonBlocks = parseCommonBlocks(newCoursesSource);
  const original = coursesSource.split('export const courses')[1].split('...newCourses')[0];
  return [
    ...parseCourses(original, commonBlocks, prices),
    ...parseCourses(newCoursesSource, commonBlocks, prices),
  ];
}

function hoursLabel(course) {
  return course.hours ? `${course.hours}h` : 'a confirmar';
}

function priceLine(course) {
  return [
    course.title,
    'EAD',
    `2 primeiras mensalidades: ${course.prices.firstTwoMonths}`,
    `A partir da 3ª, valor cheio: ${course.prices.original}`,
    `Pagando em dia: ${course.prices.punctuality}`,
    `Egresso FEMAF: ${course.prices.egress}`,
    `Teto de desconto: ${TETO}%`,
  ].join('. ') + '.';
}

function simplePriceItems(course) {
  return [
    `2 primeiras mensalidades: ${course.prices.firstTwoMonths}.`,
    `A partir da 3ª mensalidade, valor cheio: ${course.prices.original}.`,
    `Pagando em dia: ${course.prices.punctuality}. Este é o valor comum, quando a pessoa não tem outro desconto.`,
    `Quem já se formou na FEMAF: ${course.prices.egress} de desconto a partir da 3ª mensalidade.`,
    'Pós-graduação não tem desconto de ENEM.',
    'Segunda graduação não vale para pós.',
    `Teto de desconto: ${TETO}%.`,
    'Os descontos não se somam. Se a pessoa tiver mais de uma condição, diga só a maior porcentagem.',
  ];
}

function renderPriceIndex(courses) {
  const lines = courses.map(priceLine);
  const htmlLines = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('\n');
  return `
<article id="tabela-precos">
  <h2>TABELA DE PREÇOS DA PÓS — um bloco por curso</h2>
  <p>Esta é a fonte de preço da pós-graduação. Leia o bloco do curso da pergunta. Não use preço de graduação. O valor das 2 primeiras mensalidades, o valor cheio e o valor pagando em dia estão em reais. O desconto de egresso está só em porcentagem.</p>
  ${htmlLines}
  <pre>${escapeHtml(lines.join('\n'))}</pre>
</article>`;
}

function renderSimplePriceGuide(courses) {
  const defaultCourse = courses.find((course) => course.slug !== 'psicopedagogia');
  const psico = courses.find((course) => course.slug === 'psicopedagogia');
  const blocks = courses
    .map(
      (course) =>
        `<h3>${escapeHtml(course.title)}</h3>${list(simplePriceItems(course))}`,
    )
    .join('\n');

  return `
<article id="como-falar-de-preco">
  <h2>Como escolher o valor da mensalidade da pós</h2>
  <p>Franco, siga esta ordem. Não pule etapa. Não invente valor. Não some desconto. Não use preço de graduação. No desconto extra, fale só a porcentagem.</p>
  <h3>O que a pós tem e o que não tem</h3>
  <ul>
    <li>A pós é EAD, no portal FEMAF DIGITAL.</li>
    <li>As 2 primeiras mensalidades custam R$ 50,00 em todos os cursos.</li>
    <li>Pós não tem desconto de ENEM. Ter nota do ENEM não baixa o preço da pós.</li>
    <li>Segunda graduação não vale para pós.</li>
    <li>Quem já se formou na FEMAF tem 50% de desconto a partir da 3ª mensalidade.</li>
    <li>O teto de desconto da pós é 60%.</li>
  </ul>
  <h3>Passo a passo</h3>
  <ol>
    <li>Pergunte o nome do curso de pós.</li>
    <li>Confira se o curso está na lista desta base. Se não estiver, diga que não consta no catálogo atual.</li>
    <li>Diga que as 2 primeiras mensalidades custam R$ 50,00.</li>
    <li>A partir da 3ª, use o valor do curso. Quase todos: pagando em dia ${escapeHtml(defaultCourse.prices.punctuality)}. Psicopedagogia Clínica e Institucional: pagando em dia ${escapeHtml(psico.prices.punctuality)}.</li>
    <li>Pergunte se a pessoa já se formou na FEMAF. Se sim, o desconto de egresso é 50%.</li>
    <li>Se a pessoa não for egresso, use o valor pagando em dia.</li>
    <li>Os descontos não se somam. Diga só a maior porcentagem. O teto é 60%.</li>
  </ol>
  <h3>Exemplos prontos</h3>
  <ul>
    <li>MBA em Gestão de Pessoas, sem ser egresso: 2 primeiras mensalidades R$ 50,00. Depois, pagando em dia, ${escapeHtml(defaultCourse.prices.punctuality)}.</li>
    <li>MBA em Gestão de Pessoas, já se formou na FEMAF: 2 primeiras mensalidades R$ 50,00. Depois, 50% de desconto.</li>
    <li>Psicopedagogia Clínica e Institucional, sem ser egresso: 2 primeiras mensalidades R$ 50,00. Depois, pagando em dia, ${escapeHtml(psico.prices.punctuality)}.</li>
    <li>Psicopedagogia, já se formou na FEMAF: 2 primeiras mensalidades R$ 50,00. Depois, 50% de desconto.</li>
    <li>Qualquer pós, ENEM 720: a nota do ENEM não muda o preço da pós. Use o valor pagando em dia, se a pessoa não for egresso.</li>
  </ul>
  <p>Os preços abaixo já estão prontos. Leia o bloco do curso certo.</p>
  ${blocks}
</article>`;
}

function courseFaq(course) {
  return [
    {
      question: 'Qual o preço deste curso?',
      answer: `${course.title}: as 2 primeiras mensalidades custam ${course.prices.firstTwoMonths}. A partir da 3ª, o valor cheio é ${course.prices.original}. Pagando em dia, fica ${course.prices.punctuality}.`,
    },
    {
      question: 'Este curso tem desconto de ENEM?',
      answer: 'Não. Pós-graduação não tem desconto de ENEM. A nota do ENEM não muda o preço.',
    },
    {
      question: 'Quem já se formou na FEMAF tem desconto?',
      answer: `Sim. O desconto de egresso é ${course.prices.egress} a partir da 3ª mensalidade. O teto de desconto da pós é ${TETO}%. Os descontos não se somam.`,
    },
    {
      question: 'Como faço para me matricular?',
      answer: `A matrícula da pós é pelo portal ${PORTAL_URL} ou pelo WhatsApp ${WHATSAPP_DISPLAY}. Não use o vestibular da graduação para pós.`,
    },
  ]
    .map(
      (item) =>
        `<div class="faq-item"><p><strong>${escapeHtml(item.question)}</strong></p><p>${escapeHtml(item.answer)}</p></div>`,
    )
    .join('\n');
}

function renderCourseArticle(course) {
  const disciplines = course.disciplines.map((item) =>
    item.workload ? `${item.name} — ${item.workload}h` : item.name,
  );
  return `
<article id="${escapeHtml(course.slug)}" class="course">
  <h2>Título: ${escapeHtml(course.title)}</h2>
  ${field('Área', escapeHtml(course.areaLabel))}
  ${field('Modalidade', 'EAD')}
  ${field('Carga horária', escapeHtml(hoursLabel(course)))}
  ${field('Página do curso', `<a href="${PORTAL_URL}curso/${escapeHtml(course.slug)}/">${PORTAL_URL}curso/${escapeHtml(course.slug)}/</a>`)}
  ${field('Matrícula', `WhatsApp ${WHATSAPP_DISPLAY} ou o botão de matrícula da página do curso.`)}
  <section class="offer">
    ${field('2 primeiras mensalidades', escapeHtml(course.prices.firstTwoMonths))}
    ${field('Valor cheio a partir da 3ª', `${escapeHtml(course.prices.original)}, sem desconto`)}
    ${field('Pagando em dia', `${escapeHtml(course.prices.punctuality)}. Este é o valor comum quando a pessoa não tem outro desconto.`)}
    ${field('Egresso FEMAF', `${escapeHtml(course.prices.egress)} de desconto a partir da 3ª mensalidade.`)}
    ${field('Teto de desconto', `${TETO}%`)}
    <h4>Como escolher o valor deste curso</h4>
    ${list(simplePriceItems(course))}
  </section>
  <h3>Sobre o curso</h3>
  <p>${escapeHtml(course.fullDescription)}</p>
  <h3>Ementa</h3>
  <p>${escapeHtml(course.syllabus)}</p>
  <h3>Disciplinas</h3>
  ${list(disciplines)}
  <h3>Perguntas frequentes</h3>
  ${courseFaq(course)}
</article>`;
}

function renderHtml(courses) {
  const index = courses
    .map(
      (course) =>
        `<li><a href="#${escapeHtml(course.slug)}">${escapeHtml(course.title)}</a></li>`,
    )
    .join('\n');

  const areaIndex = Object.entries(AREA_LABELS)
    .map(([id, label]) => {
      const areaCourses = courses.filter((course) => course.area === id);
      if (!areaCourses.length) {
        return `<h3>${escapeHtml(label)}</h3><p>Nenhum curso desta área está listado no catálogo atual. Os MBAs de finanças e controladoria ficam na área de Administração.</p>`;
      }
      return `<h3>${escapeHtml(label)}</h3>${list(areaCourses.map((course) => course.title))}`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <meta name="description" content="Fonte de conhecimento da pós-graduação EAD da FEMAF para atendimento automatizado." />
  <title>Fonte de conhecimento — Pós-graduação FEMAF</title>
  <style>
    body { font-family: Georgia, "Times New Roman", serif; max-width: 52rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; color: #111; line-height: 1.55; }
    h1, h2, h3 { font-family: Arial, Helvetica, sans-serif; line-height: 1.25; }
    h1 { font-size: 1.75rem; }
    h2 { margin-top: 2.5rem; padding-top: 1.25rem; border-top: 1px solid #ccc; }
    .field { margin: 0.35rem 0 0.7rem; }
    .label { display: block; font-family: Arial, Helvetica, sans-serif; font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; color: #444; }
    .value { display: block; }
    .offer { background: #f6f6f6; padding: 0.9rem 1rem; margin: 1rem 0; }
    nav ul { padding-left: 1.2rem; }
    .note { background: #fff8e5; padding: 0.9rem 1rem; }
  </style>
</head>
<body>
  <header>
    <h1>Fonte de conhecimento — Pós-graduação EAD FEMAF</h1>
    ${renderPriceIndex(courses)}
    ${renderSimplePriceGuide(courses)}
    <p>Faculdade de Educação Memorial Adelaide Franco (FEMAF). Marca da pós: FEMAF DIGITAL. Documento de referência para atendimento de pós-graduação.</p>
    <p class="note"><strong>Regra principal:</strong> esta base é só de pós-graduação. Não use preço, desconto, vestibular ou turno da graduação para responder sobre pós.</p>
    <p><strong>Portal:</strong> <a href="${PORTAL_URL}">${PORTAL_URL}</a></p>
    <p><strong>WhatsApp:</strong> ${WHATSAPP_DISPLAY}</p>
    <p><strong>Modalidade:</strong> EAD. <strong>Quantidade de cursos:</strong> ${courses.length}.</p>
  </header>

  <nav>
    <h2>Índice desta base</h2>
    <ul>
      <li><a href="#tabela-precos">Tabela de preços da pós</a></li>
      <li><a href="#como-falar-de-preco">Como escolher o valor da mensalidade</a></li>
      <li><a href="#sobre-a-pos">Sobre a pós-graduação</a></li>
      <li><a href="#areas">Cursos por área</a></li>
      <li><a href="#como-responder">Como responder perguntas de pós</a></li>
      ${index}
    </ul>
  </nav>

  <article id="sobre-a-pos">
    <h2>Sobre a pós-graduação</h2>
    ${field('Instituição', 'Faculdade de Educação Memorial Adelaide Franco (FEMAF)')}
    ${field('Marca', 'FEMAF DIGITAL')}
    ${field('Modalidade', 'EAD')}
    ${field('Portal', `<a href="${PORTAL_URL}">${PORTAL_URL}</a>`)}
    ${field('WhatsApp', WHATSAPP_DISPLAY)}
    ${field('Quantidade de cursos', String(courses.length))}
    <p>A FEMAF oferece especializações e MBAs em EAD no portal FEMAF DIGITAL, separado do catálogo de graduação. São ${courses.length} opções, filtradas por área de conhecimento.</p>
  </article>

  <article id="areas">
    <h2>Cursos por área</h2>
    ${areaIndex}
  </article>

  <article id="como-responder">
    <h2>Como responder perguntas de pós-graduação</h2>
    ${list([
      'Se a pessoa pedir pós-graduação, especialização ou MBA, esta página é a fonte. Não confundir com os cursos de graduação.',
      'A pós-graduação FEMAF é EAD, no portal https://posgraduacao.femaf.com.br/ (marca FEMAF DIGITAL).',
      `Há ${courses.length} cursos nas áreas de Educação, Serviço Social, Administração, Saúde e Tecnologia. O site também lista o filtro Ciências Contábeis; os MBAs de finanças e controladoria ficam na área de Administração.`,
      'Como falar de preço da pós, em frases curtas: pergunte o nome do curso. Diga que as 2 primeiras mensalidades custam R$ 50,00. Depois, use o valor do curso.',
      `A partir da 3ª mensalidade, quase todos os cursos: ${courses.find((course) => course.slug !== 'psicopedagogia').prices.original}. Pagando em dia: ${courses.find((course) => course.slug !== 'psicopedagogia').prices.punctuality}. Quem já se formou na FEMAF: 50%.`,
      `Psicopedagogia Clínica e Institucional: ${courses.find((course) => course.slug === 'psicopedagogia').prices.original}. Pagando em dia: ${courses.find((course) => course.slug === 'psicopedagogia').prices.punctuality}. Egresso FEMAF: 50%.`,
      'O teto de desconto da pós é 60%.',
      'Pós não tem desconto de ENEM. Segunda graduação não vale para pós. Os descontos não se somam.',
      'Não use preço de graduação para pós. Não invente duração nem turno.',
      'Inscrição da pós não é a mesma URL da graduação (vestibular2.femaf.com.br). Para pós, use posgraduacao.femaf.com.br ou o WhatsApp da página.',
      'Se perguntarem se a FEMAF tem pós em um tema: confira a lista desta página. Se não estiver listado, diga que não consta no catálogo atual de pós EAD e ofereça os cursos próximos ou o contato no site.',
    ])}
  </article>

  ${courses.map(renderCourseArticle).join('\n')}

  <footer>
    <p>Página de referência interna. Não faz parte da navegação pública do portal.</p>
  </footer>
</body>
</html>
`;
}

function renderPricePage(courses) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Preços pós-graduação FEMAF — base do agente</title>
</head>
<body>
  <h1>Preços da pós-graduação FEMAF</h1>
  <p>Leia o bloco do curso da pergunta. Não misture com graduação. O valor das 2 primeiras mensalidades, o valor cheio e o valor pagando em dia estão em reais. O desconto de egresso está só em porcentagem. Os descontos não se somam: se houver mais de uma condição, diga só a maior porcentagem. O teto de desconto da pós é 60%.</p>
  ${renderPriceIndex(courses)}
  ${renderSimplePriceGuide(courses)}
</body>
</html>
`;
}

const courses = loadCourses();
if (courses.length !== 27) {
  throw new Error(`Esperava 27 cursos de pós, encontrei ${courses.length}`);
}

const knowledgePath = join(ROOT, 'public', 'fonte-agente-pos.html');
const pricePath = join(ROOT, 'public', 'fonte-agente-precos.html');
writeFileSync(knowledgePath, renderHtml(courses), 'utf8');
writeFileSync(pricePath, renderPricePage(courses), 'utf8');
console.log(`Generated ${courses.length} postgraduate courses`);
console.log(`Agent knowledge page: ${knowledgePath}`);
console.log(`Agent price page: ${pricePath}`);
