'use strict';

/* =====================================================================
   CONFIGURAÇÃO: vídeo, tempos e nomes das faixas.
   Os tempos são os do vídeo no YouTube, em segundos.
   ===================================================================== */
const CONFIG = {
  video: 'wIG4h7lvj4Y',
  inicio: 2,              // corta o silêncio do começo
  fim: 259,               // corta os aplausos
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
  esperaMaxima: 20000     // ms até desistir de carregar o YouTube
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
  t: CONFIG.inicio,   // posição atual, no tempo do vídeo
  faixa: 0,
  player: null,
  pronto: false,      // o player do YouTube já aceita comandos
  carregando: false,
  tocando: false,
  iniciou: false,     // a música já tocou ao menos uma vez neste player
  terminou: false,
  terminouEm: 0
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
   PLAYER DO YOUTUBE: só carrega no primeiro play
   ===================================================================== */
let tentativa = 0;       // identifica a carga atual; respostas de cargas antigas são ignoradas
let relogioCarga = 0;
let relogioInicio = 0;
let bloqueios = 0;       // quantas vezes o aparelho impediu a música de começar

function carregarPlayer() {
  const minha = ++tentativa;
  estado.carregando = true;
  avisar('');
  atualizarBotoes();
  precarregarFaixas();

  const falhou = () => { if (minha === tentativa) mostrarErro(); };
  relogioCarga = setTimeout(falhou, CONFIG.esperaMaxima);

  const criar = () => { if (minha === tentativa) criarPlayer(minha); };
  if (window.YT && window.YT.Player) { criar(); return; }

  window.onYouTubeIframeAPIReady = criar;
  const script = document.createElement('script');
  script.src = 'https://www.youtube.com/iframe_api';
  script.onerror = () => { script.remove(); falhou(); };
  document.head.append(script);
}

function criarPlayer(minha) {
  const alvo = document.createElement('div');
  el.capa.replaceChildren(alvo, el.foto);   // o player toca atrás da foto

  const seAtual = (acao) => (evento) => { if (minha === tentativa) acao(evento); };
  estado.player = new YT.Player(alvo, {
    width: '100%',
    height: '100%',
    videoId: CONFIG.video,
    playerVars: {
      autoplay: 1,
      playsinline: 1,
      rel: 0,
      controls: 0,         // sem barra do YouTube: quem controla são os botões do site
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,   // sem anotações sobre o vídeo
      start: Math.floor(estado.t),
      end: CONFIG.fim,
      origin: location.origin
    },
    events: {
      onReady: seAtual(aoFicarPronto),
      onStateChange: seAtual((e) => aoMudarEstado(e.data)),
      onError: seAtual(mostrarErro),
      onAutoplayBlocked: seAtual(pedirToque)
    }
  });
  travarVideo(true);
}

/** Travado, o vídeo fica atrás da foto e ignora mouse, toque e teclado. */
function travarVideo(sim) {
  el.capa.classList.toggle('liberada', !sim);
  const video = el.capa.querySelector('iframe');
  if (video) video.toggleAttribute('inert', sim);
}

function aoFicarPronto() {
  clearTimeout(relogioCarga);
  estado.pronto = true;
  travarVideo(true);
  // Se a pessoa mudou de trecho enquanto carregava, vale a posição nova
  if (Math.abs(estado.player.getCurrentTime() - estado.t) > 1.5) pular(estado.t);
  estado.player.playVideo();
  esperarInicio();
}

function esperarInicio() {
  clearTimeout(relogioInicio);
  relogioInicio = setTimeout(pedirToque, 5000);
}

/** Alguns celulares impedem o som de começar sozinho. Primeiro pede outro toque no botão;
    se não bastar, tira a foto e libera o toque no vídeo até a música começar. */
function pedirToque() {
  if (estado.iniciou) return;
  // Internet lenta não é bloqueio: continua esperando
  if (estado.player.getPlayerState() === YT.PlayerState.BUFFERING) { esperarInicio(); return; }
  clearTimeout(relogioInicio);
  bloqueios++;
  estado.carregando = false;
  atualizarBotoes();
  if (bloqueios === 1) {
    avisar('Toque de novo no botão de play.');
  } else {
    travarVideo(false);
    avisar('Toque no vídeo para começar.');
  }
}

function mostrarErro() {
  tentativa++;             // invalida qualquer resposta atrasada
  clearTimeout(relogioCarga);
  clearTimeout(relogioInicio);
  pararLoop();
  bloqueios = 0;
  el.capa.classList.remove('liberada');
  Object.assign(estado, { player: null, pronto: false, carregando: false, tocando: false, iniciou: false });
  avisar('');
  atualizarBotoes();

  const caixa = document.createElement('div');
  caixa.className = 'capa-erro';
  caixa.setAttribute('role', 'alert');
  const texto = document.createElement('p');
  texto.textContent = 'Não foi possível tocar a música aqui.';
  const link = document.createElement('a');
  link.href = `https://www.youtube.com/watch?v=${CONFIG.video}&t=${CONFIG.inicio}s`;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'Ouvir no YouTube';
  caixa.append(texto, link);
  el.capa.replaceChildren(caixa);
}

/** O botão reflete sempre o que o YouTube informa, não o que foi clicado. */
function aoMudarEstado(novo) {
  const E = YT.PlayerState;

  if (novo === E.PLAYING) {
    if (estado.terminou) {
      // Evento atrasado, logo depois do fim: mantém parado
      if (performance.now() - estado.terminouEm < 500) { estado.player.pauseVideo(); return; }
      // Play vindo de fora do site (fone, tela de bloqueio) depois do fim: recomeça
      estado.terminou = false;
      pular(CONFIG.inicio);
    }
    clearTimeout(relogioInicio);
    avisar('');
    travarVideo(true);
    estado.iniciou = true;
    estado.tocando = true;
    estado.carregando = false;
    iniciarLoop();
  } else if (novo === E.BUFFERING) {
    pararLoop();
    if (!estado.terminou) estado.carregando = true;
  } else if (novo === E.ENDED) {
    finalizar();
    return;
  } else {
    // PAUSED, CUED ou não iniciado
    pararLoop();
    if (novo === E.PAUSED) { sincronizar(); estado.carregando = false; }
    estado.tocando = false;
  }
  atualizarBotoes();
}

/** Baixa as outras faixas depois do primeiro play, para a troca ser imediata. */
function precarregarFaixas() {
  CONFIG.faixas.forEach((_, i) => { new Image().src = `img/faixa${i + 1}.webp`; });
}

/* =====================================================================
   SINCRONIZAÇÃO: lê o tempo do vídeo enquanto ele toca
   ===================================================================== */
let quadro = 0;
let vigia = 0;
const leitura = { valor: -1, em: 0, alvo: null, alvoEm: 0 };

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

/** Tempo atual, suavizado: o YouTube atualiza o valor em degraus. */
function lerTempo() {
  const agora = performance.now();
  const bruto = estado.player.getCurrentTime();

  // Logo depois de um salto o YouTube ainda devolve a posição antiga
  if (leitura.alvo !== null) {
    if (Math.abs(bruto - leitura.alvo) > 1.5 && agora - leitura.alvoEm < 3000) return estado.t;
    leitura.alvo = null;
    leitura.valor = -1;
  }

  if (bruto !== leitura.valor) {
    leitura.valor = bruto;
    leitura.em = agora;
  }
  const suave = bruto + (estado.tocando ? Math.min(0.5, (agora - leitura.em) / 1000) : 0);
  // Evita que o traço recue alguns pixels quando chega uma leitura nova
  return suave < estado.t && estado.t - suave < 0.5 ? estado.t : suave;
}

function sincronizar() {
  if (!estado.pronto || estado.terminou) return;
  const t = lerTempo();
  if (t >= CONFIG.fim) { finalizar(); return; }
  estado.t = Math.max(CONFIG.inicio, t);
  renderizar();
}

/** Fim da música: o desenho fica completo e o próximo play recomeça do início. */
function finalizar() {
  pararLoop();
  Object.assign(estado, {
    t: CONFIG.fim, terminou: true, terminouEm: performance.now(), tocando: false, carregando: false
  });
  if (estado.pronto && estado.player.getPlayerState() !== YT.PlayerState.ENDED) estado.player.pauseVideo();
  renderizar();
  atualizarBotoes();
}

/* =====================================================================
   CONTROLES
   ===================================================================== */
function pular(t) {
  estado.t = t;
  leitura.alvo = t;
  leitura.alvoEm = performance.now();
  estado.player.seekTo(t, true);
}

function irPara(t) {
  t = limitar(t, CONFIG.inicio, CONFIG.fim);
  if (t >= CONFIG.fim) { finalizar(); return; }
  estado.terminou = false;
  if (estado.pronto) pular(t);
  else estado.t = t;      // antes do primeiro play, só escolhe de onde começar
  renderizar();
}

function alternar() {
  if (estado.terminou) irPara(CONFIG.inicio);
  if (!estado.pronto) {
    if (!estado.carregando) carregarPlayer();
    return;
  }
  if (estado.tocando) { estado.player.pauseVideo(); return; }
  estado.player.playVideo();
  if (!estado.iniciou) esperarInicio();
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
