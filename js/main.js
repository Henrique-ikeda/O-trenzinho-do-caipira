'use strict';

/* =====================================================================
   CONFIGURAÇÃO: música, tempos e nomes das faixas.
   Os tempos são os da gravação original, em segundos. O arquivo de áudio
   começa no segundo `inicio` dela.
   ===================================================================== */
const CONFIG = {
  audio: 'audio/trenzinho.m4a',
  link: 'https://www.youtube.com/watch?v=wIG4h7lvj4Y&t=2s',  // só aparece se o áudio falhar
  inicio: 2,
  fim: 259,               // fim do desenho; o acorde final ainda soa por um instante
  inicioDesenho: 0.0175,  // onde o traço começa, como fração da largura da imagem
  faixas: [
    // fimDesenho: onde o traço termina na imagem. \u00AD marca onde o nome pode quebrar.
    { nome: 'Partida',              inicio: 2,   fim: 29,  fimDesenho: 0.983 },
    { nome: 'Viagem',               inicio: 29,  fim: 60,  fimDesenho: 0.983 },
    { nome: 'Melodia e contrastes', inicio: 60,  fim: 202, fimDesenho: 0.983 },
    { nome: 'Desacele\u00ADração',  inicio: 202, fim: 239, fimDesenho: 0.983 },
    { nome: 'Chegada',              inicio: 239, fim: 259, fimDesenho: 0.749 }
  ],
  passoTeclado: 5,        // segundos por toque nas setas do teclado
  limiteVoltar: 3,        // "voltar" nos primeiros segundos vai para a faixa anterior
  esperaMaxima: 20000     // ms sem receber nada até desistir de carregar a música
};

/* ---------- Elementos da página ---------- */
const $ = (seletor) => document.querySelector(seletor);
const $$ = (seletor) => [...document.querySelectorAll(seletor)];

const el = {
  capa: $('#capa'),
  foto: $('#capa img'),
  aviso: $('#aviso'),
  desenho: $('#desenho'),
  desenhos: $$('[data-desenho]'),
  tocadas: $$('.tocada'),
  cabeca: $('.cabeca'),
  decorridos: $$('[data-decorrido]'),
  restante: $('#restante'),
  partes: $$('#partes li'),
  botoesTocar: $$('[data-tocar]')
};

/* ---------- Estado ---------- */
const estado = {
  t: CONFIG.inicio,   // posição atual, no tempo da gravação
  faixa: 0,
  querTocar: false,   // a pessoa pediu para tocar
  carregando: false,
  tocando: false,
  terminou: false
};

/* =====================================================================
   CONTAS (não mexem na página)
   ===================================================================== */
const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

/** Índice da última faixa cujo início já passou. */
function faixaEm(t) {
  let i = 0;
  while (i < CONFIG.faixas.length - 1 && t >= CONFIG.faixas[i + 1].inicio) i++;
  return i;
}

/** Fração da largura da imagem já desenhada (0 a 1). */
function fracaoRevelada(t, i) {
  const f = CONFIG.faixas[i];
  const p = limitar((t - f.inicio) / (f.fim - f.inicio), 0, 1);
  return CONFIG.inicioDesenho + p * (f.fimDesenho - CONFIG.inicioDesenho);
}

/** Caminho inverso: do ponto clicado (fração da largura) para o tempo. */
function tempoNoPonto(fracao, i) {
  const f = CONFIG.faixas[i];
  const p = limitar((fracao - CONFIG.inicioDesenho) / (f.fimDesenho - CONFIG.inicioDesenho), 0, 0.999);
  return f.inicio + p * (f.fim - f.inicio);
}

function formatar(segundos) {
  const s = Math.max(0, Math.floor(segundos));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/* =====================================================================
   DESENHO NA TELA
   ===================================================================== */
function trocarTexto(no, texto) {
  if (no.textContent !== texto) no.textContent = texto;
}

function mostrarFaixa(i) {
  el.desenhos.forEach((d) => {
    d.classList.remove('f' + (estado.faixa + 1));
    d.classList.add('f' + (i + 1));
  });
  el.partes.forEach((li, n) => {
    li.classList.toggle('passou', n < i);
    li.classList.toggle('atual', n === i);
    if (n === i) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  estado.faixa = i;
}

function renderizar() {
  const i = faixaEm(estado.t);
  if (i !== estado.faixa) mostrarFaixa(i);

  const r = fracaoRevelada(estado.t, i);
  const corte = `inset(0 ${((1 - r) * 100).toFixed(3)}% 0 0)`;
  el.tocadas.forEach((camada) => { camada.style.clipPath = corte; });
  el.cabeca.style.left = (r * 100).toFixed(3) + '%';

  // O restante sai do decorrido já arredondado, para os dois somarem sempre 4:17
  const decorrido = Math.floor(estado.t - CONFIG.inicio + 0.001);
  el.decorridos.forEach((no) => trocarTexto(no, formatar(decorrido)));
  trocarTexto(el.restante, '-' + formatar(CONFIG.fim - CONFIG.inicio - decorrido));
}

function atualizarBotoes() {
  const raiz = document.documentElement;
  raiz.classList.toggle('tocando', estado.tocando);
  raiz.classList.toggle('carregando', estado.carregando);
  el.botoesTocar.forEach((b) => {
    b.setAttribute('aria-label', estado.tocando ? 'Pausar' : 'Tocar');
    b.setAttribute('aria-busy', String(estado.carregando));
  });
}

let relogioAviso = 0;
function avisar(texto, duracao) {
  clearTimeout(relogioAviso);
  el.aviso.textContent = texto;
  el.aviso.hidden = !texto;
  if (duracao) relogioAviso = setTimeout(() => avisar(''), duracao);
}

/* =====================================================================
   MÚSICA: o arquivo só é baixado no primeiro play
   ===================================================================== */
const musica = new Audio();
let salto = null;        // posição pedida antes de a música poder ir até ela
let baixando = false;
let relogioCarga = 0;

function tocar() {
  if (!musica.hasAttribute('src')) {
    el.capa.replaceChildren(el.foto);   // tira a mensagem de erro, se houver
    precarregarFaixas();
    salto = estado.t;
    musica.src = CONFIG.audio;
  }
  estado.querTocar = true;
  estado.carregando = musica.readyState < 3;
  avisar('');
  atualizarBotoes();
  if (estado.carregando) esperarCarga();
  darPlay();
}

function pausar() {
  estado.querTocar = false;
  clearTimeout(relogioCarga);
  musica.pause();
  estado.tocando = estado.carregando = false;
  atualizarBotoes();
}

function darPlay() {
  musica.play().catch((erro) => {
    // Os outros erros chegam pelo evento "error"
    if (erro.name !== 'NotAllowedError') return;
    pausar();
    avisar('Toque de novo no botão de play.');
  });
}

/** Desiste se a internet ficar muito tempo sem entregar nada. */
function esperarCarga() {
  clearTimeout(relogioCarga);
  relogioCarga = setTimeout(mostrarErro, CONFIG.esperaMaxima);
}

/** Leva a música até o tempo t da gravação. */
function pular(t) {
  estado.t = t;
  leitura.valor = -1;
  if (!musica.hasAttribute('src')) return;   // antes do primeiro play, só escolhe de onde começar
  if (musica.readyState < 1) { salto = t; return; }

  const s = t - CONFIG.inicio;
  const faixas = musica.seekable;
  if (faixas.length && s <= faixas.end(faixas.length - 1)) {
    salto = null;
    musica.currentTime = s;
  } else {
    salto = t;
    baixarInteira();
  }
}

/** Alguns servidores simples não deixam saltar no arquivo. Nesse caso, baixa a música toda. */
async function baixarInteira() {
  if (baixando) return;
  baixando = true;
  estado.carregando = estado.querTocar;
  atualizarBotoes();
  try {
    const resposta = await fetch(CONFIG.audio);
    if (!resposta.ok) throw new Error(resposta.status);
    musica.src = URL.createObjectURL(await resposta.blob());
    if (estado.querTocar) darPlay();
  } catch {
    mostrarErro();
  }
  baixando = false;
}

function mostrarErro() {
  clearTimeout(relogioCarga);
  pararLoop();
  musica.pause();
  musica.removeAttribute('src');
  musica.load();
  salto = null;
  Object.assign(estado, { querTocar: false, carregando: false, tocando: false });
  avisar('');
  atualizarBotoes();

  const caixa = document.createElement('div');
  caixa.className = 'capa-erro';
  caixa.setAttribute('role', 'alert');
  const texto = document.createElement('p');
  texto.textContent = 'Não foi possível tocar a música aqui.';
  const link = document.createElement('a');
  link.href = CONFIG.link;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'Ouvir no YouTube';
  caixa.append(texto, link);
  el.capa.replaceChildren(caixa);
}

/* O botão reflete o que a música está fazendo de fato, não o que foi clicado. */
musica.addEventListener('loadedmetadata', () => { if (salto !== null) pular(salto); });
musica.addEventListener('progress', () => { if (estado.carregando) esperarCarga(); });
musica.addEventListener('error', () => { if (musica.hasAttribute('src')) mostrarErro(); });
musica.addEventListener('ended', () => { if (!estado.terminou) finalizar(); });
musica.addEventListener('waiting', () => {
  pararLoop();
  if (estado.terminou) return;
  estado.carregando = true;
  esperarCarga();
  atualizarBotoes();
});
musica.addEventListener('playing', () => {
  if (musica.paused) return;
  clearTimeout(relogioCarga);
  if (estado.terminou) {
    if (musica.currentTime + CONFIG.inicio >= CONFIG.fim) return;   // acorde final soando
    irPara(CONFIG.inicio);   // play vindo de fora do site (fone, tela de bloqueio): recomeça
  }
  Object.assign(estado, { querTocar: true, tocando: true, carregando: false });
  avisar('');
  atualizarBotoes();
  iniciarLoop();
});
musica.addEventListener('pause', () => {
  // A troca de arquivo e o fim da música também pausam; aqui só interessa a pausa de verdade
  if (!musica.paused || baixando || estado.terminou || musica.ended) return;
  pararLoop();
  sincronizar();
  estado.querTocar = estado.tocando = estado.carregando = false;
  atualizarBotoes();
});

/** Baixa as outras faixas depois do primeiro play, para a troca ser imediata. */
function precarregarFaixas() {
  CONFIG.faixas.forEach((_, i) => { new Image().src = `img/faixa${i + 1}.webp`; });
}

/* =====================================================================
   SINCRONIZAÇÃO: lê o tempo da música enquanto ela toca
   ===================================================================== */
let quadro = 0;
let vigia = 0;
const leitura = { valor: -1, em: 0 };

function iniciarLoop() {
  pararLoop();
  leitura.valor = -1;
  const passo = () => {
    quadro = requestAnimationFrame(passo);
    sincronizar();
  };
  quadro = requestAnimationFrame(passo);
  // Com a aba em segundo plano o requestAnimationFrame para; o vigia garante o corte no fim
  vigia = setInterval(sincronizar, 1000);
}

function pararLoop() {
  cancelAnimationFrame(quadro);
  clearInterval(vigia);
}

/** Tempo atual, suavizado: alguns navegadores atualizam o valor em degraus. */
function lerTempo() {
  if (salto !== null) return estado.t;   // ainda a caminho da posição pedida
  const agora = performance.now();
  const bruto = musica.currentTime + CONFIG.inicio;

  if (bruto !== leitura.valor) {
    leitura.valor = bruto;
    leitura.em = agora;
  }
  const suave = bruto + (estado.tocando ? Math.min(0.5, (agora - leitura.em) / 1000) : 0);
  // Evita que o traço recue alguns pixels quando chega uma leitura nova
  return suave < estado.t && estado.t - suave < 0.5 ? estado.t : suave;
}

function sincronizar() {
  if (!musica.hasAttribute('src') || estado.terminou) return;
  const t = lerTempo();
  if (t >= CONFIG.fim) { finalizar(); return; }   // o acorde final segue soando
  estado.t = Math.max(CONFIG.inicio, t);
  renderizar();
}

/** Fim da música: o desenho fica completo e o próximo play recomeça do início. */
function finalizar() {
  pararLoop();
  clearTimeout(relogioCarga);
  salto = null;
  Object.assign(estado, {
    t: CONFIG.fim, terminou: true, querTocar: false, tocando: false, carregando: false
  });
  renderizar();
  atualizarBotoes();
}

/* =====================================================================
   CONTROLES
   ===================================================================== */
function irPara(t) {
  t = limitar(t, CONFIG.inicio, CONFIG.fim);
  if (t >= CONFIG.fim) { finalizar(); musica.pause(); return; }
  estado.terminou = false;
  pular(t);
  renderizar();
}

function alternar() {
  if (estado.querTocar) { pausar(); return; }
  if (estado.terminou) { musica.pause(); irPara(CONFIG.inicio); }
  tocar();
}

function voltar() {
  const i = estado.faixa;
  const inicio = CONFIG.faixas[i].inicio;
  const vaiAnterior = i > 0 && estado.t - inicio <= CONFIG.limiteVoltar;
  irPara(vaiAnterior ? CONFIG.faixas[i - 1].inicio : inicio);
}

function avancar() {
  const proxima = CONFIG.faixas[estado.faixa + 1];
  irPara(proxima ? proxima.inicio : CONFIG.fim);
}

function clicarNoDesenho(evento) {
  // Enter ou espaço não têm posição de clique: avança como a seta do teclado
  if (evento.detail === 0) { irPara(estado.t + CONFIG.passoTeclado); return; }
  const caixa = el.desenho.getBoundingClientRect();
  irPara(tempoNoPonto((evento.clientX - caixa.left) / caixa.width, estado.faixa));
}

function teclado(evento) {
  if (evento.altKey || evento.ctrlKey || evento.metaKey || evento.shiftKey) return;
  const sentido = { ArrowLeft: -1, ArrowRight: 1 }[evento.key];
  if (!sentido) return;
  evento.preventDefault();
  irPara(estado.t + sentido * CONFIG.passoTeclado);
}

async function compartilhar() {
  const url = location.href.split('#')[0];
  try {
    if (navigator.share) await navigator.share({ title: document.title, url });
    else {
      await navigator.clipboard.writeText(url);
      avisar('Link copiado.', 3000);
    }
  } catch (erro) {
    if (erro.name !== 'AbortError') avisar('Não foi possível compartilhar.', 3000);
  }
}

/* =====================================================================
   ACORDEÃO: no celular o título de cada parte vira um botão.
   No computador os textos ficam sempre abertos.
   ===================================================================== */
function prepararAcordeao() {
  const celular = matchMedia('(max-width: 767.98px)');

  $$('.parte').forEach((parte) => {
    const titulo = parte.querySelector('.parte-titulo');
    const texto = parte.querySelector('.parte-texto');
    const botao = document.createElement('button');
    const sinal = document.createElement('span');
    botao.type = 'button';
    botao.setAttribute('aria-controls', texto.id);
    sinal.className = 'sinal';
    sinal.setAttribute('aria-hidden', 'true');

    const atualizar = () => {
      const aberta = parte.classList.contains('aberta');
      botao.setAttribute('aria-expanded', String(aberta));
      sinal.textContent = aberta ? '–' : '+';
    };
    botao.addEventListener('click', () => { parte.classList.toggle('aberta'); atualizar(); });

    const adaptar = () => {
      if (celular.matches && !botao.isConnected) {
        botao.append(...titulo.childNodes, sinal);
        titulo.append(botao);
      } else if (!celular.matches && botao.isConnected) {
        sinal.remove();
        titulo.append(...botao.childNodes);
        botao.remove();
      }
    };
    atualizar();
    adaptar();
    celular.addEventListener('change', adaptar);
  });
}

/* ---------- Início ---------- */
el.partes.forEach((li, i) => trocarTexto(li.lastElementChild, CONFIG.faixas[i].nome));
el.botoesTocar.forEach((b) => b.addEventListener('click', alternar));
$('#voltar').addEventListener('click', voltar);
$('#avancar').addEventListener('click', avancar);
$('#compartilhar').addEventListener('click', compartilhar);
el.desenho.addEventListener('click', clicarNoDesenho);
document.addEventListener('keydown', teclado);
prepararAcordeao();
renderizar();
