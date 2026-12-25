'use strict'
const $ = s => document.querySelector(s)
// Monta elementos sempre como texto: nada vindo de fora vira código na página.
function h(tag, props, ...filhos) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'flex') e.style.flex = v
    else if (k in e) e[k] = v
    else e.setAttribute(k, v)
  }
  e.append(...filhos.flat(3).filter(x => x != null && x !== false && x !== ''))
  return e
}
const svg = (tag, at, ...f) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in at) e.setAttribute(k, at[k]); e.append(...f); return e }
const icone = d => svg('svg', { viewBox: '0 0 24 24', class: 'i', 'aria-hidden': 'true' }, svg('path', { d }))
const marca = () => svg('svg', { viewBox: '0 0 32 32', class: 'v', 'aria-hidden': 'true' }, svg('path', { d: 'M4 5h7l5 15 5-15h7L19 28h-6z', fill: 'url(#prata)' }))
const I = { corte: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 4L8.100 15.900M14.500 14.500L20 20M8.100 8.100L12 12', fila: 'M4 6h16M4 12h10M4 18h7M17 13v7l5-3.500z', gente: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.500a4 4 0 0 1 0 7M18 14.500a7 7 0 0 1 4 6.500', filme: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4', andamento: 'M4 6h16v12H4zM4 10h16M9 6v4M15 6v4', mais: 'M12 5v14M5 12h14', agenda: 'M4 6h16v14H4zM4 10.500h16M8.500 3.500v5M15.500 3.500v5', certo: 'M5 12.500l4.500 4.500L19 7.500', cima: 'M6 14l6-6 6 6', baixo: 'M6 10l6 6 6-6', x: 'M6 6l12 12M18 6L6 18', antes: 'M14 6l-6 6 6 6', depois: 'M10 6l6 6-6 6', toca: 'M8 5v14l11-7z', pausa: 'M8 5v14M16 5v14', celular: 'M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2', sem: 'M12 8v5M12 16.500v.010M12 3.500l9.500 16.500h-19z', lixo: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }

/* ---------- A conversa com o PC passa pela parte Android do app ---------- */
const esperas = {}
let vezes = 0
const ponte = (metodo, ...a) => new Promise((ok, nao) => { const id = ++vezes; esperas[id] = [ok, nao]; PC[metodo](id, ...a) })
function deVolta(id, cod, texto) {
  const e = esperas[id]; if (!e) return
  delete esperas[id]
  if (cod === 200) return e[0](JSON.parse(texto))
  if (cod === 401) desligado('O PC desconectou este celular. Para usar de novo, conecte outra vez.')
  e[1](Object.assign(Error(texto), { cod }))
}
const api = (rota, corpo = {}) => ponte('pedir', rota, JSON.stringify(corpo))

/* ---------- O que fica guardado no celular ---------- */
// pela parte Android, que grava na hora: o localStorage perderia a última mudança se o app fosse fechado logo em seguida
const ler = (k, v) => { try { return JSON.parse(PC.ler(k)) ?? v } catch { return v } }
const guardar = (k, v) => PC.guardar(k, JSON.stringify(v))
let D = ler('dados', null) // a última coisa que o PC contou
let OPS = ler('mudancas', []) // entregas marcadas aqui que ainda não chegaram ao PC
let IDS = ler('ids', {}) // de qual lembrete do PC é cada um que nasceu aqui
let online = null, aba = 'andamento'

const mesmo = (l, o) => o.id ? l.id === o.id : l.chave === o.chave
function aplicar(ls, o) {
  if (o.novo) return ls.some(l => mesmo(l, o)) ? ls : [...ls, { id: o.id, chave: o.chave, dia: o.dia, texto: o.texto, feito: 0 }]
  if (o.apagar) return ls.filter(l => !mesmo(l, o))
  return ls.map(l => mesmo(l, o) ? { ...l, ...('feito' in o ? { feito: +o.feito } : { dia: o.dia, texto: o.texto }) } : l)
}
const resolver = o => o.chave && IDS[o.chave] ? { ...o, id: IDS[o.chave] } : o
const lembretes = () => OPS.map(resolver).reduce(aplicar, D?.lembretes || []).sort((a, b) => a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : a.feito - b.feito)
const pendente = l => OPS.map(resolver).some(o => mesmo(l, o))
function anotar(o) { OPS.push(o); guardar('mudancas', OPS); desenhar(true); sincronizar() }

let indo = null, deNovo = false, gravado = 0
function sincronizar() { // um por vez: primeiro entrega o que foi mudado aqui, depois busca as novidades
  if (indo) { deNovo = true; return indo }
  indo = (async () => {
    try {
      while (OPS.length) {
        const primeira = OPS[0], o = resolver(primeira)
        let r = null
        try { r = await api(o.apagar ? 'apagar-lembrete' : 'lembrete', o.novo ? { chave: o.chave, dia: o.dia, texto: o.texto } : o.apagar ? { id: o.id } : 'feito' in o ? { id: o.id, feito: o.feito } : { id: o.id, dia: o.dia, texto: o.texto }) }
        catch (e) { if (!e.cod || e.cod === 401) throw e; if (e.cod >= 500) break } // tropeço do PC: fica guardado para a próxima. Se ele recusou, aquilo já não existe mais lá
        if (o.novo && r) { IDS[o.chave] = r.id; guardar('ids', IDS); o.id = r.id }
        if (r && D) D.lembretes = aplicar(D.lembretes, o)
        if (OPS[0] === primeira) OPS.shift() // a lista pode ter sido limpa enquanto o PC respondia
        guardar('mudancas', OPS)
      }
      const novo = await api('resumo')
      const assina = x => x && JSON.stringify([x.itens, x.lembretes, x.clientes, x.ligada, x.volta, x.espera]), mudou = assina(D) !== assina(novo)
      D = { ...novo, em: Date.now() }; online = true
      if (mudou || D.em - gravado > 60000) { guardar('dados', D); gravado = D.em }
      if (Object.keys(IDS).length > 300) { IDS = Object.fromEntries(Object.entries(IDS).slice(-200)); guardar('ids', IDS) }
    } catch { online = false }
    if (PC.conectado()) desenhar()
  })().finally(() => { indo = null; if (deNovo) { deNovo = false; sincronizar() } })
  return indo
}
let relogio, rodada = 0, quedas = 0
async function rodar() {
  const eu = ++rodada // só a última chamada continua: voltar ao app não pode deixar duas buscas correndo juntas
  clearTimeout(relogio)
  if (document.hidden) return // com o app fora da tela não há o que buscar
  if (PC.conectado()) await sincronizar()
  if (eu !== rodada) return
  quedas = online === false ? quedas + 1 : 0
  relogio = setTimeout(rodar, online === false ? Math.min(30000, 6000 + quedas * 3000) : D?.itens.some(t => t.status === 'editando') ? 3000 : 6000)
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) rodar() })

/* ---------- Peças ---------- */
let some
function recado(t) { const r = $('#recado'), aberto = () => r.matches(':popover-open'); r.textContent = t; if (r.showPopover) { if (aberto()) r.hidePopover(); r.showPopover() } clearTimeout(some); some = setTimeout(() => { r.textContent = ''; if (r.showPopover && aberto()) r.hidePopover() }, 5000) } // por cima de tudo, até de uma janela aberta
const botao = (rotulo, f, { classe = '', ic, ...mais } = {}) => {
  const b = h('button', { type: 'button', className: classe, ...mais, onclick: async () => { b.disabled = true; try { await f() } catch (e) { recado(e.message) } finally { b.disabled = false } } }, ic && icone(ic), rotulo)
  return b
}
const soIcone = (rotulo, ic, f, mais = {}) => botao('', f, { classe: 'ico', ic, 'aria-label': rotulo, ...mais })
const tempo = s => s == null ? '' : Math.floor(s / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0')
const quando = s => { const d = (Date.now() / 1000 - s) / 86400, f = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' }); return d < 1 / 24 ? f.format(-Math.max(1, Math.floor(d * 1440)), 'minute') : d < 1 ? f.format(-Math.floor(d * 24), 'hour') : d < 30 ? f.format(-Math.floor(d), 'day') : new Date(s * 1000).toLocaleDateString('pt-BR') }
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
function janela(...partes) { const j = $('#janela'); j.replaceChildren(...partes.flat().filter(Boolean)); if (!j.open) j.showModal(); j.scrollTop = 0; return j }
const fechar = () => $('#janela').close()
$('#janela').addEventListener('close', () => $('#janela').replaceChildren()) // para o vídeo que estava tocando
$('#janela').addEventListener('click', e => { if (e.target === e.currentTarget && e.clientY < e.target.getBoundingClientRect().top && !E.enviando) fechar() })
$('#janela').addEventListener('cancel', e => { if (E.enviando) e.preventDefault() })
const titulo = (t, nivel = 'h2') => h(nivel, { id: 'janela-titulo' }, t)
const confirmar = (pergunta, detalhe, sim, f) => janela(h('div', { className: 'form' }, titulo(pergunta), detalhe && h('p', { className: 'fraco' }, detalhe), h('div', { className: 'botoes' }, botao(sim, async () => { await f(); fechar() }, { classe: 'perigo' }), h('button', { type: 'button', onclick: fechar }, 'Cancelar'))))
const acao = (rota, corpo, m) => async () => { await api(rota, corpo); if (m) recado(m); await sincronizar() }

/* ---------- Conectar ao PC ---------- */
let tentativa = 0
const parar = ms => new Promise(r => setTimeout(r, ms))
const PASSOS = () => h('ol', { className: 'passos' }, ['No PC, abra o Vulto for Editors.', 'Entre em Ajustes, Dispositivos.', 'Clique em Conectar novo dispositivo.'].map(x => h('li', {}, x)))
function conectar(aviso) {
  tentativa++
  document.body.className = 'sozinha'
  tela(h('div', { className: 'ligar' }, marca(), h('div', {}, h('h1', {}, 'Conecte ao seu PC'), h('p', { className: 'fraco' }, 'Este celular ainda não está ligado ao Vulto do seu PC. Os dois conversam direto pelo seu Wi-Fi, sem login e sem senha.')),
    aviso && h('p', { className: 'ruim', role: 'alert' }, aviso), PASSOS(), botao('Conectar ao PC', () => procurar(''), { classe: 'forte', ic: I.celular })))
}
async function procurar(endereco) {
  const eu = ++tentativa, vale = () => eu === tentativa
  const passo = (...x) => tela(h('div', { className: 'ligar' }, marca(), ...x, botao('Cancelar', () => conectar(), { classe: 'leve' })))
  passo(h('div', {}, h('h1', {}, 'Procurando o seu PC'), h('p', { className: 'espera' }, endereco ? `Tentando em ${endereco}` : 'Olhando os aparelhos deste Wi-Fi')))
  let achado = null
  for (let n = 0; n < 90; n++) {
    let r
    try { r = await ponte('procurar', achado || endereco) } catch (e) { r = { achados: [] } }
    if (!vale()) return
    const a = r.achados.find(x => x.aceita) || r.achados[0]
    if (a?.aceita) { achado = a.endereco; break }
    if (!a) return naoAchei(endereco)
    if (!achado) { achado = a.endereco; passo(h('div', {}, h('h1', {}, 'Achei o PC. Falta liberar lá'), h('p', { className: 'espera' }, 'Esperando você clicar em Conectar novo dispositivo')), PASSOS()) }
    await parar(2000)
    if (!vale()) return
    if (n === 89) return conectar('O PC não liberou a conexão a tempo.')
  }
  try {
    const { numero } = await ponte('parear', achado)
    if (!vale()) return
    passo(h('div', {}, h('p', { className: 'fraco' }, 'O PC precisa mostrar este mesmo número'), h('b', { className: 'numero' }, numero.slice(0, 3) + ' ' + numero.slice(3))), h('p', {}, 'Se for igual, clique em “Sim, conectar” no PC. Se for diferente, recuse.'), h('p', { className: 'espera' }, 'Esperando a sua resposta no PC'))
    for (let tropecos = 0; ;) {
      await parar(1000)
      if (!vale()) return
      let estado
      try { ({ estado } = await ponte('esperar')); tropecos = 0 } catch (e) { if (e.cod || ++tropecos > 8) throw e; continue } // uma falha do Wi-Fi não joga fora a aprovação
      if (!vale()) return
      if (estado === 'recusado') return conectar('A conexão foi recusada no PC.')
      if (estado === 'aceito') { online = true; document.body.className = ''; aba = 'andamento'; desenhar(true); recado('Conectado ao seu PC.'); return rodar() }
    }
  } catch (e) { if (vale()) conectar(e.message) }
}
function naoAchei(antes) {
  const campo = h('input', { inputMode: 'decimal', autocomplete: 'off', placeholder: 'Ex.: 192.168.0.10', value: antes, maxLength: 15 })
  tela(h('div', { className: 'ligar' }, marca(), h('div', {}, h('h1', {}, 'Não achei o seu PC'), h('p', { className: 'fraco' }, 'O celular e o PC precisam estar no mesmo Wi-Fi, com o Vulto aberto no PC.')), PASSOS(), botao('Procurar de novo', () => procurar(''), { classe: 'forte' }),
    h('form', { className: 'form', onsubmit: e => { e.preventDefault(); const v = campo.value.trim().replaceAll(',', '.'); if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return recado('Digite o endereço como aparece no PC.'); procurar(v) } }, h('label', {}, 'Ou digite o endereço que aparece no PC', campo), h('button', {}, 'Tentar este endereço'))))
}
function desligado(aviso) {
  if (!PC.conectado()) return
  PC.esquecer()
  // o que nasceu aqui e ainda não chegou vai para o próximo PC; o resto era daquele
  OPS = OPS.filter(o => o.chave && !IDS[o.chave]); D = null; IDS = {}; online = null
  guardar('mudancas', OPS); guardar('dados', D); guardar('ids', IDS)
  Object.assign(N, { cliente: null, dados: null, molde: null, videos: new Set(), obs: '' })
  if ($('#janela').open) fechar()
  conectar(aviso)
}
function sobrePc() {
  janela(h('div', { className: 'form' }, h('div', {}, titulo(D?.pc || 'Seu PC'), h('p', { className: 'meta' }, online ? 'Conectado. Os dois falam direto, com a conexão cifrada.' : `Fora de alcance${D ? '. Última conversa ' + quando(D.em / 1000) : ''}.`)),
    !online && h('p', {}, 'Para comandar o PC, ele precisa estar ligado, com o Vulto aberto e no mesmo Wi-Fi. As entregas que você marcar aqui vão para ele quando a conexão voltar.'), !online && h('p', { className: 'fraco' }, 'Se você tirou este celular na lista do PC, toque em Desconectar e conecte de novo.'),
    h('div', { className: 'botoes' }, botao('Tentar agora', async () => { PC.insistir(); await sincronizar(); if (online) { fechar(); recado('Conectado ao seu PC.') } else recado('Ainda não alcancei o PC.') }, { classe: 'forte' }),
      botao('Desconectar', async () => confirmar('Desconectar deste PC?', OPS.length ? 'Há entregas marcadas aqui que ainda não chegaram ao PC.' : 'Para usar de novo, é só conectar outra vez.', 'Desconectar', async () => {
        const avisou = await api('sair').then(() => true, () => false)
        desligado(avisou ? '' : 'O PC estava fora de alcance. Lá, tire este celular em Ajustes, Dispositivos.')
      }), { classe: 'perigo' }))))
}

/* ---------- Andamento ---------- */
const ETAPAS = [['preparar', 'Preparando o vídeo', 1.2], ['referencia', 'Estudando o molde', 1.3], ['cortes', 'Fazendo os cortes', 1.2], ['motions', 'Criando os motions', 2.4], ['render', 'Renderizando', 1.8], ['conferir', 'Conferindo', 1.1], ['entregar', 'Entregando', .9]]
const t100 = t => { const n = Math.max(0, ETAPAS.findIndex(e => e[0] === t.etapa)), soma = l => l.reduce((s, e) => s + e[2], 0); return Math.round(100 * (soma(ETAPAS.slice(0, n)) + ETAPAS[n][2] * (t.pct || 0) / 100) / soma(ETAPAS)) }
const simbolo = ic => h('span', { className: 'simbolo' }, icone(ic))
const vazio = (ic, nome, texto, ...f) => h('div', { className: 'carta vazio' }, simbolo(ic), h('h2', {}, nome), h('p', {}, texto), f)
const minutos = t => `há ${Math.max(1, Math.round((D.agora - t.iniciado_em) / 60))} min`
// o que muda a cada instante é trocado no lugar, sem refazer a tela embaixo do dedo da pessoa
function pulsar() {
  for (const e of document.querySelectorAll('[data-vivo]')) {
    const t = D.itens.find(x => x.id === +e.dataset.vivo); if (!t || t.status !== 'editando') continue
    const p = t100(t), a = e.querySelector('.anel')
    a.style.setProperty('--p', p + '%'); a.firstChild.textContent = p + '%'; a.setAttribute('aria-label', p + '% das etapas')
    e.querySelector('.detalhe').textContent = t.detalhe || ''; e.querySelector('.ha').textContent = minutos(t)
  }
}
const resumoDoDia = (...l) => h('div', { className: 'dia-a-dia' }, l.map(([ic, valor, nome, alvo, classe]) => h('button', { type: 'button', className: classe || '', disabled: !valor, onclick: () => document.getElementById(alvo)?.scrollIntoView({ behavior: 'smooth' }) }, icone(ic), h('b', {}, valor), h('span', {}, nome))))
const sobre = t => [t.cliente, t.duracao && tempo(t.duracao), t.ajuste && 'ajuste: ' + t.ajuste.slice(0, 60)].filter(Boolean).join(' · ')
const tirar = (t, peca) => t.versao > 1 ? peca('Cancelar ajuste', async () => confirmar('Cancelar este ajuste?', 'O vídeo volta para Prontos do jeito que estava.', 'Cancelar ajuste', acao('tirar', { id: t.id }, 'Ajuste cancelado.')))
  : peca('Tirar da fila', async () => confirmar('Tirar este vídeo da fila?', 'O vídeo original continua no PC.', 'Tirar', acao('tirar', { id: t.id })))
function andamento() {
  const ls = D.itens.filter(t => t.status !== 'pronto'), agora = ls.filter(t => t.status === 'editando'), espera = ls.filter(t => t.status === 'na_fila'), erros = ls.filter(t => t.status === 'erro'), prontos = D.itens.filter(t => t.status === 'pronto')
  const hoje = iso(new Date()), perto = lembretes().filter(l => !l.feito && l.dia <= iso(new Date(Date.now() + 864e5))), fora = !online
  return [resumoDoDia([I.fila, espera.length, 'na fila', 'na-fila'], [I.sem, erros.length, erros.length === 1 ? 'precisa de você' : 'precisam de você', 'com-erro', erros.length ? 'atencao' : ''], [I.certo, prontos.length, prontos.length === 1 ? 'pronto' : 'prontos', 'os-prontos']),
    perto.length > 0 && h('section', {}, h('button', { type: 'button', className: 'cru lembra', onclick: () => { C.dia = perto[0].dia; C.mes = C.dia.slice(0, 7); ir('entregas') } }, simbolo(I.agenda), h('div', {}, h('h3', {}, perto[0].texto), h('span', { className: perto[0].dia < hoje ? 'meta ruim' : 'meta' }, nomeDia(perto[0].dia) + (perto.length > 1 ? `, e mais ${perto.length - 1}` : ''))), icone(I.depois))),
    erros.length > 0 && h('section', { id: 'com-erro' }, h('div', { className: 'topo' }, h('h2', {}, 'Precisam de você')), h('div', { className: 'linhas' }, erros.map(t => h('article', { className: 'carta form falhou' }, h('div', {}, h('h3', {}, t.nome), h('span', { className: 'meta' }, sobre(t)), h('p', { className: 'ruim' }, t.erro)),
      h('div', { className: 'botoes' }, botao('Tentar de novo', acao('tentar', { id: t.id }, 'De volta para a fila.'), { disabled: fora }), tirar(t, (r, f) => botao(r, f, { classe: 'leve', disabled: fora }))))))),
    h('section', {}, h('div', { className: 'topo' }, h('h1', {}, agora.length ? 'Editando agora' : 'Andamento'), ls.length > erros.length && botao(D.ligada ? 'Pausar' : 'Continuar', acao('ligar', { ligada: !D.ligada }, D.ligada ? 'Fila pausada. O vídeo de agora termina.' : 'A fila continua.'), { ic: D.ligada ? I.pausa : I.toca, disabled: fora })),
      agora.map(t => { const n = Math.max(0, ETAPAS.findIndex(e => e[0] === t.etapa))
        return h('article', { className: 'carta agora', 'data-vivo': t.id }, h('div', { className: 'cab' }, h('span', { className: 'anel', style: `--p:${t100(t)}%`, role: 'img', 'aria-label': `${t100(t)}% das etapas` }, h('b', {}, t100(t) + '%')), h('div', {}, h('h3', {}, t.nome), h('span', { className: 'meta' }, sobre(t)))),
          h('div', { className: 'regua', role: 'img', 'aria-label': `Etapa ${n + 1} de 7` }, ETAPAS.map(([, , peso], k) => h('div', { className: 'clipe' + (k < n ? ' feito' : k === n ? ' vez' : ''), flex: `${peso} 1 0` }))),
          h('div', { className: 'diz' }, h('b', {}, ETAPAS[n][1]), h('span', { className: 'meta ha' }, minutos(t))), h('p', { className: 'meta detalhe' }, t.detalhe),
          botao('Parar edição', async () => confirmar('Parar esta edição?', 'O que já foi feito fica guardado no PC. Dá para continuar depois.', 'Parar', acao('parar', { id: t.id }, 'Parando…')), { classe: 'leve', disabled: fora })) }),
      (D.volta || D.espera) && h('div', { className: 'parado' }, icone(I.sem), h('div', {}, h('p', {}, D.volta ? `O limite do Claude foi atingido. A fila continua sozinha às ${new Date(D.volta * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.` : D.espera.texto), botao('Tentar agora', acao('ligar', { ligada: true }, 'O PC vai tentar de novo.'), { classe: 'pequeno', disabled: fora }))),
      !ls.length && vazio(I.filme, 'Nada na fila', 'Escolha um vídeo e o PC começa a editar.', botao('Novo vídeo', async () => ir('novo'), { classe: 'forte', ic: I.mais }))),
    espera.length > 0 && h('section', { id: 'na-fila' }, h('div', { className: 'topo' }, h('h2', {}, D.ligada ? 'Na fila' : 'Na fila, pausada')), h('div', { className: 'linhas' }, espera.map((t, k) => h('article', { className: 'carta cab' }, h('span', { className: 'vezes' }, k + 1), h('div', {}, h('h3', {}, t.nome), h('span', { className: 'meta' }, sobre(t))),
      k > 0 && soIcone('Subir na fila', I.cima, acao('mover', { id: t.id, cima: true }), { disabled: fora }), tirar(t, (r, f) => soIcone(r, I.x, f, { disabled: fora })))))),
    prontos.length > 0 && h('section', { id: 'os-prontos' }, h('div', { className: 'topo' }, h('h2', {}, 'Prontos')), h('div', { className: 'prontos' }, prontos.map(t => h('button', { type: 'button', className: 'pronto', onclick: () => ver(t) }, h('div', { className: 'capa' }, capa(`/arquivo/capa/${t.id}.jpg?v=${t.versao}`), svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svg('path', { d: I.toca }))), h('div', {}, h('h3', {}, t.nome), h('span', { className: 'meta' }, `${t.cliente} · ${quando(t.pronto_em)}`))))))]
}
const capa = src => { const i = h('img', { src, alt: '', loading: 'lazy', onerror: () => { i.style.visibility = 'hidden' } }); return i } // com o PC fora, fica o fundo liso
function ver(t) {
  const texto = h('textarea', { maxLength: 2000, placeholder: 'Ex.: legenda mais embaixo e zoom mais suave' }), lembrar = h('input', { type: 'checkbox', checked: true })
  const filme = q => `${PC.filme()}/arquivo/${q}/${t.id}.mp4?v=${t.versao}`
  const video = h('video', { controls: true, autoplay: true, playsInline: true, src: filme('pronto'), poster: `/arquivo/capa/${t.id}.jpg?v=${t.versao}`, onerror: () => recado('Não consegui abrir o vídeo. Confira se o PC está ligado.') })
  let antes = false
  const troca = t.tem_antes && botao('Ver o antes', async () => { const s = video.currentTime; antes = !antes; video.src = filme(antes ? 'antes' : 'pronto'); video.currentTime = s; troca.textContent = antes ? 'Ver o depois' : 'Ver o antes'; await video.play() })
  janela(h('div', { className: 'form' }, h('div', { className: 'cab' }, h('div', {}, titulo(t.nome), h('span', { className: 'meta' }, `${t.cliente} · molde ${t.molde || 'apagado'}${t.versao > 1 ? ' · versão ' + t.versao : ''}`)), soIcone('Fechar', I.x, async () => fechar())),
    !online ? h('p', { className: 'fraco' }, 'Para assistir, o PC precisa estar ligado e no mesmo Wi-Fi.') : t.existe ? video : h('p', { className: 'ruim' }, 'O arquivo não está mais na pasta de entregas do PC.'), online && t.existe && troca,
    t.resumo && h('div', {}, h('p', {}, t.resumo.resumo), t.resumo.conferir.length > 0 && [h('h3', {}, 'Confira antes de enviar'), h('ul', {}, t.resumo.conferir.map(x => h('li', {}, x)))]),
    h('label', {}, 'Quer mudar alguma coisa?', texto), h('label', { className: 'marcar' }, lembrar, h('span', {}, h('b', {}, 'Lembrar neste molde'), 'Os próximos vídeos já saem com esse ajuste.')),
    botao('Pedir ajuste', async () => { await api('ajuste', { id: t.id, texto: texto.value, lembrar: lembrar.checked }); fechar(); recado('Ajuste no começo da fila.'); await sincronizar() }, { classe: 'forte toda', disabled: !online })))
}

/* ---------- Novo vídeo ---------- */
const N = { cliente: null, dados: null, molde: null, videos: new Set(), obs: '', antes: false }, E = { enviando: false }
async function abrirCliente(id, manter) {
  if (N.cliente !== id) Object.assign(N, { cliente: id, dados: null, molde: null, videos: new Set() })
  N.erro = ''
  if (!manter) desenhar(true)
  let d
  try { d = await api('cliente', { id }) } catch (e) { if (N.cliente === id && !N.dados) { N.erro = e.message; if (aba === 'novo') desenhar(true) } throw e }
  if (N.cliente !== id) return
  N.dados = d
  const bons = d.moldes.filter(m => m.pronto), tem = new Set(d.videos.map(v => v.chave))
  if (!bons.some(m => m.id === N.molde)) N.molde = bons.length === 1 ? bons[0].id : null
  N.videos = new Set([...N.videos].filter(k => tem.has(k)))
  if (aba === 'novo') desenhar(true)
}
function novo() {
  if (!online) return [vazio(I.sem, 'O PC está fora de alcance', 'Para mandar um vídeo novo, deixe o PC ligado, com o Vulto aberto e no mesmo Wi-Fi.', botao('Tentar agora', async () => { PC.insistir(); await sincronizar(); if (!online) recado('Ainda não alcancei o PC.') }, { classe: 'forte' }))]
  if (!D.clientes.length) return [vazio(I.gente, 'Nenhum cliente ainda', 'Cadastre o primeiro cliente e o molde dele no PC. Depois, daqui você só escolhe.')]
  if (!D.clientes.some(c => c.id === N.cliente)) { const c = D.clientes[0]; queueMicrotask(() => abrirCliente(c.id).catch(e => recado(e.message))) }
  const d = N.dados, bons = d?.moldes.filter(m => m.pronto) || []
  const enfileirar = botao('', async () => {
    const r = await api('editar', { cliente: N.cliente, molde: N.molde, videos: [...N.videos], obs: N.obs, antes: N.antes })
    N.videos.clear(); N.obs = ''; N.antes = false; N.dados = null
    recado(r.n === 1 ? 'Vídeo na fila do PC.' : `${r.n} vídeos na fila do PC.`); await sincronizar(); ir('andamento')
  }, { classe: 'forte' })
  const contar = () => { const n = N.videos.size; enfileirar.disabled = !(n && N.molde); enfileirar.textContent = !N.molde ? 'Escolha o molde' : !n ? 'Escolha o vídeo' : n === 1 ? 'Colocar na fila' : `Colocar ${n} vídeos na fila` }
  contar()
  let passo = 0
  const parte = (t, lado, ...x) => h('section', {}, h('div', { className: 'topo' }, h('div', { className: 'cab' }, h('i', { className: 'passo', 'aria-hidden': 'true' }, ++passo), h('h2', {}, t)), lado), x)
  return [parte('Cliente', null, h('div', { className: 'fichas' }, D.clientes.map(c => h('button', { type: 'button', className: 'ficha', 'aria-pressed': String(c.id === N.cliente), onclick: () => abrirCliente(c.id).catch(e => recado(e.message)) }, h('span', { className: 'letra', 'aria-hidden': 'true' }, (c.nome || '?')[0].toUpperCase()), c.nome)))),
    !d ? N.erro ? h('div', { className: 'carta form' }, h('p', { className: 'ruim' }, N.erro), botao('Tentar de novo', () => abrirCliente(N.cliente))) : h('p', { className: 'espera' }, 'Buscando no PC') : [
      parte('Molde', null, bons.length ? h('div', { className: 'fichas' }, bons.map(m => { const b = h('button', { type: 'button', className: 'molde', 'aria-pressed': String(m.id === N.molde), onclick: () => { N.molde = m.id; b.parentNode.querySelectorAll('.molde').forEach(x => x.setAttribute('aria-pressed', String(x === b))); contar() } }, h('div', { className: 'capa' }, capa(`/arquivo/molde/${m.id}/capa.jpg`)), h('span', {}, m.nome)); return b })) : h('p', { className: 'fraco' }, d.moldes.some(m => !m.erro) ? 'O PC ainda está preparando o molde deste cliente. Volte em instantes.' : 'Este cliente ainda não tem molde. Adicione um no PC.')),
      parte('Vídeo', botao('Enviar do celular', enviar, { ic: I.celular }), d.aviso && h('p', { className: 'ruim' }, d.aviso), d.videos.length ? [h('p', { className: 'meta' }, `Da pasta “${d.pasta}” do PC`), h('div', { className: 'crus' }, d.videos.map(v => {
        const b = h('button', { type: 'button', className: 'cru', 'aria-pressed': String(N.videos.has(v.chave)), onclick: () => { N.videos.has(v.chave) ? N.videos.delete(v.chave) : N.videos.add(v.chave); b.setAttribute('aria-pressed', String(N.videos.has(v.chave))); contar() } }, capa(`/arquivo/mini/${v.chave}.jpg`),
          h('div', {}, h('h3', {}, v.nome), h('span', { className: 'meta' }, { pronto: 'Já editado', na_fila: 'Na fila', editando: 'Editando agora', erro: 'Deu erro' }[v.situacao] || quando(v.em))), h('i', {}, icone(I.certo)))
        return b
      }))] : !d.aviso && h('p', { className: 'fraco' }, d.pasta ? 'Não há vídeos na pasta deste cliente no PC. Envie um do celular.' : 'Este cliente ainda não tem pasta no PC. Envie um vídeo do celular que ela é criada.')),
      parte('Recado', null, h('div', { className: 'form' }, h('textarea', { 'aria-label': 'Recado para esta edição', maxLength: 2000, placeholder: 'Opcional. Ex.: destacar a palavra “free”', oninput: e => { N.obs = e.target.value } }, N.obs),
        h('label', { className: 'marcar' }, h('input', { type: 'checkbox', checked: N.antes, onchange: e => { N.antes = e.target.checked } }), h('span', {}, h('b', {}, 'Gerar também o “antes”'), 'O vídeo cru com os mesmos cortes, para o antes e depois.')))),
      h('div', { className: 'disparar' }, enfileirar)]]
}
let progresso = null
async function enviar() {
  const quem = N.cliente
  E.enviando = true
  progresso = novoProgresso()
  try { chegou(await ponte('enviar', quem), quem) }
  finally { E.enviando = false; progresso = null; if ($('#janela').open) fechar(); await abrirCliente(quem, true).catch(() => {}) }
}
const novoProgresso = () => ({ nome: h('h3', {}, 'Escolha o vídeo'), barra: h('progress', { max: 100, value: 0, 'aria-label': 'Envio' }), diz: h('span', { className: 'meta' }, '') })
function chegou(r, quem) {
  for (const k of r.chaves) if (k && N.cliente === quem) N.videos.add(k)
  const n = r.chaves.length, foi = n ? n === 1 ? 'Um vídeo chegou ao PC.' : `${n} vídeos chegaram ao PC.` : ''
  if (r.aviso || foi) recado([foi, r.aviso].filter(Boolean).join(' '))
}
function acabouSolto(cod, texto) { // o Android fechou o app durante a escolha, e o envio seguiu sozinho quando ele reabriu
  E.enviando = false; progresso = null
  if ($('#janela').open) fechar()
  if (cod === 200) chegou(JSON.parse(texto)); else recado(texto)
  if (N.cliente) abrirCliente(N.cliente, true).catch(() => {})
}
function andou(nome, pct, n, de) {
  if (!progresso) { E.enviando = true; progresso = novoProgresso() }
  progresso.nome.textContent = nome; progresso.barra.value = pct; progresso.diz.textContent = `${pct}%${de > 1 ? `, vídeo ${n} de ${de}` : ''}. Deixe o app aberto.`
  if (!$('#janela').open) janela(h('div', { className: 'form' }, titulo('Enviando para o PC'), progresso.nome, progresso.barra, progresso.diz, h('button', { type: 'button', onclick: () => PC.pararEnvio() }, 'Cancelar envio')))
}

/* ---------- Entregas ---------- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const doIso = s => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d) }
const porExtenso = (s, o) => { const t = doIso(s).toLocaleDateString('pt-BR', o); return t[0].toUpperCase() + t.slice(1) }
const nomeDia = s => { const n = Math.round((doIso(s) - doIso(iso(new Date()))) / 864e5); return n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : n < 0 ? `Atrasado, era ${porExtenso(s, { day: 'numeric', month: 'long' })}` : porExtenso(s, { weekday: 'long', day: 'numeric', month: 'long' }) }
const C = { mes: null, dia: null }
function entregas() {
  const hoje = iso(new Date()); C.dia ||= hoje; C.mes ||= C.dia.slice(0, 7)
  const ls = lembretes(), classe = l => l.feito ? 'feito' : l.dia < hoje ? 'atrasado' : '', primeiro = doIso(C.mes + '-01'), dias = [], d = new Date(primeiro)
  d.setDate(1 - primeiro.getDay())
  do { dias.push(iso(d)); d.setDate(d.getDate() + 1) } while (dias.length % 7 || iso(d).slice(0, 7) === C.mes)
  const virar = n => async () => { const x = doIso(C.mes + '-01'); x.setMonth(x.getMonth() + n); C.mes = iso(x).slice(0, 7); desenhar(true) }
  const linha = (l, dia) => h('li', { className: classe(l) }, h('input', { type: 'checkbox', checked: !!l.feito, 'aria-label': 'Entregue: ' + l.texto, onchange: e => anotar({ id: l.id, chave: l.chave, feito: e.target.checked }) }),
    h('button', { type: 'button', onclick: () => editar(l) }, h('p', { className: 'quebras' }, l.texto), (dia || pendente(l)) && h('span', { className: 'meta' }, [dia && nomeDia(l.dia), pendente(l) && 'vai para o PC quando ele voltar'].filter(Boolean).join(' · '))))
  const meus = ls.filter(l => l.dia === C.dia), outros = ls.filter(l => !l.feito && l.dia !== C.dia)
  return [h('section', {}, h('div', { className: 'topo' }, h('h1', {}, porExtenso(C.mes + '-01', { month: 'long', year: 'numeric' })), h('div', { className: 'cab' }, soIcone('Mês anterior', I.antes, virar(-1)), soIcone('Próximo mês', I.depois, virar(1)))),
    h('div', { className: 'semana', 'aria-hidden': 'true' }, ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map(x => h('span', {}, x))),
    h('div', { className: 'mes' }, dias.map(s => { const x = ls.filter(l => l.dia === s), ruim = x.find(l => classe(l) === 'atrasado'), aberto = x.find(l => !l.feito)
      return h('button', { type: 'button', className: `dia${s.slice(0, 7) !== C.mes ? ' fora' : ''}${s === hoje ? ' hoje' : ''}`, 'aria-pressed': String(s === C.dia), 'aria-label': porExtenso(s, { day: 'numeric', month: 'long' }) + (x.length ? `, ${plural(x.length, 'entrega', 'entregas')}` : ''), onclick: () => { C.dia = s; C.mes = s.slice(0, 7); desenhar(true) } }, +s.slice(8), x.length > 0 && h('i', { className: ruim ? 'atrasado' : aberto ? '' : 'feito' })) }))),
    h('section', {}, h('div', { className: 'topo' }, h('h2', {}, porExtenso(C.dia, { weekday: 'long', day: 'numeric', month: 'long' }))), meus.length > 0 && h('ul', { className: 'falta' }, meus.map(l => linha(l))), botao('Marcar entrega', async () => editar({ dia: C.dia, texto: '' }), { classe: 'forte toda', ic: I.mais })),
    outros.length > 0 && h('section', {}, h('div', { className: 'topo' }, h('h2', {}, 'A entregar')), h('ul', { className: 'falta' }, outros.slice(0, 12).map(l => linha(l, true))))]
}
function editar(l) {
  const existe = l.id || l.chave, texto = h('textarea', { maxLength: 500, placeholder: 'Ex.: entregar 2 vídeos do Greg' }, l.texto), dia = h('input', { type: 'date', value: l.dia, required: true })
  janela(h('form', { className: 'form', onsubmit: e => {
    e.preventDefault(); const t = texto.value.trim(), d = dia.value
    if (!t) return recado('Escreva o que você vai entregar.')
    fechar(); C.dia = d; C.mes = d.slice(0, 7)
    if (!existe) anotar({ novo: 1, chave: crypto.randomUUID(), dia: d, texto: t }); else if (t !== l.texto || d !== l.dia) anotar({ id: l.id, chave: l.chave, dia: d, texto: t }); else desenhar(true)
  } }, titulo(existe ? 'Mudar a entrega' : 'Marcar entrega'), h('label', {}, 'O que entregar', texto), h('label', {}, 'Dia', dia),
    h('div', { className: 'botoes' }, h('button', { className: 'forte' }, 'Salvar'), existe && botao('Apagar', async () => { fechar(); anotar({ id: l.id, chave: l.chave, apagar: 1 }) }, { classe: 'perigo', ic: I.lixo }), h('button', { type: 'button', className: 'leve', onclick: fechar }, 'Cancelar'))))
  if (!existe) texto.focus()
}

/* ---------- Navegação ---------- */
const TELAS = { andamento: ['Andamento', I.corte, andamento], novo: ['Novo vídeo', I.mais, novo], entregas: ['Entregas', I.agenda, entregas] }
const tela = (...x) => $('#tela').replaceChildren(...x.flat(3).filter(Boolean))
let antes = '', moldura = ''
function desenhar(ja) {
  const nome = D?.pc || 'seu PC', topo = JSON.stringify([nome, online, aba, D?.itens.filter(t => t.status === 'na_fila' || t.status === 'editando').length])
  if (topo !== moldura) { // refazer o menu a cada busca engolia o toque de quem estava apertando
    moldura = topo
    const n = JSON.parse(topo)[3]
    $('#cabeca').replaceChildren(marca(), h('b', {}, 'Vulto'), h('button', { id: 'pc', type: 'button', className: online ? 'on' : online === false ? 'off' : '', onclick: sobrePc }, h('i', {}), h('span', {}, online ? nome : online === false ? 'PC fora de alcance' : 'Falando com o PC')))
    $('#menu').replaceChildren(...Object.entries(TELAS).map(([k, [t, ic]]) => h('button', { type: 'button', 'aria-current': k === aba ? 'page' : null, onclick: () => ir(k) }, h('span', { className: 'bolha' }, icone(ic), k === 'andamento' && n > 0 && h('i', {}, n)), t)))
  }
  if (!ja && E.enviando) return
  // só refaz a tela quando algo mudou, para não atrapalhar quem está lendo, rolando ou escrevendo
  const agora = JSON.stringify([aba, online, aba === 'novo' ? D?.clientes : aba === 'entregas' ? [lembretes(), OPS.length, iso(new Date())] : [D?.itens.map(({ pct, detalhe, drive_pct, ...t }) => t), D?.ligada, D?.volta, D?.espera, D?.agora && Math.floor(D.agora / 600), iso(new Date()), lembretes()]])
  if (!ja && agora === antes && D && aba === 'andamento') pulsar()
  if (!ja && (agora === antes || $('#tela').contains(document.activeElement) && document.activeElement.tagName === 'TEXTAREA')) return
  antes = agora
  if (!D) return tela(h('p', { className: 'espera' }, online === false ? 'Procurando o PC na sua rede' : 'Buscando no PC'))
  const rolado = $('#tela').scrollTop
  tela(online === false && aba !== 'novo' && h('div', { className: 'parado' }, icone(I.sem), h('span', {}, `Mostrando o que o PC contou ${quando(D.em / 1000)}. ${aba === 'entregas' ? 'O que você marcar aqui vai para ele quando a conexão voltar.' : 'Para comandar, ele precisa estar ligado, com o Vulto aberto e no mesmo Wi-Fi.'}`)), TELAS[aba][2]())
  $('#tela').scrollTop = rolado
}
function ir(k) { aba = k; desenhar(true); $('#tela').scrollTop = 0; if (k === 'novo' && N.cliente && online) abrirCliente(N.cliente, true).catch(() => {}) }
function voltar() { // o botão voltar do Android
  if ($('#janela').open) { if (!E.enviando) fechar(); return true }
  if (!PC.conectado()) { if ($('.passos') && $('.ligar .leve') === null && !$('.ligar form')) return false; conectar(); return true }
  if (aba !== 'andamento') { ir('andamento'); return true }
  return false
}

if (PC.conectado()) { desenhar(true); rodar() } else { conectar(); rodar() }
