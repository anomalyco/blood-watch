const SVG = "http://www.w3.org/2000/svg"
const enc = new TextEncoder()
const dec = new TextDecoder()
const $ = s => document.querySelector(s)

async function load(url) {
  const res = await fetch(url)
  if (!res.ok) return null
  const ct = res.headers.get("content-type") || ""
  if (WebAssembly.instantiateStreaming && ct.includes("application/wasm")) {
    try { return (await WebAssembly.instantiateStreaming(res.clone())).instance.exports } catch {}
  }
  return (await WebAssembly.instantiate(await res.arrayBuffer())).instance.exports
}

const script = $("script[data-wasm]")
const dataEl = $("#bw-data")
const query = $("#query")
const sortBy = $("#sort")
if (script && dataEl && query && sortBy) {
  const x = await load(script.dataset.wasm)
  if (x) {
    x.__wasm_call_ctors?.()
    const h = x.bw_open()
    const write = text => {
      const bytes = enc.encode(text)
      const span = x.bw_in(h, bytes.length)
      if (bytes.length && span) new Uint8Array(x.memory.buffer, Number(span & 0xffffffffn), bytes.length).set(bytes)
    }
    const apply = (span, ev) => {
      if (!span) return false
      const ptr = Number(span & 0xffffffffn)
      const len = Number(span >> 32n)
      const buf = x.memory.buffer
      const u8 = new Uint8Array(buf, ptr, len)
      const dv = new DataView(buf, ptr, len)
      let p = 0
      const r8 = () => u8[p++]
      const r16 = () => { const v = dv.getUint16(p, true); p += 2; return v }
      const r32 = () => { const v = dv.getUint32(p, true); p += 4; return v }
      const rs = () => { const n = r32(); const s = dec.decode(u8.subarray(p, p + n)); p += n; return s }
      const rn = svg => {
        if (r8() === 0) return document.createTextNode(rs())
        const tag = rs()
        const isSvg = svg || tag === "svg"
        const el = isSvg ? document.createElementNS(SVG, tag) : document.createElement(tag)
        for (let i = r16(); i > 0; i--) el.setAttribute(rs(), rs())
        for (let i = r32(); i > 0; i--) el.append(rn(isSvg))
        return el
      }
      const rns = () => { const n = r32(), out = []; for (let i = 0; i < n; i++) out.push(rn(false)); return out }
      if ((r8() & 1) && ev) ev.preventDefault()
      while (p < len) {
        const op = r8()
        if (op === 1) { const s = rs(), ns = rns(); $(s)?.replaceChildren(...ns) }
        else if (op === 2) { const s = rs(), ns = rns(); $(s)?.append(...ns) }
        else if (op === 3) { const s = rs(), n = rn(false); $(s)?.replaceWith(n) }
        else if (op === 4) { const s = rs(), v = rs(), el = $(s); if (el) el.textContent = v }
        else if (op === 5) { const s = rs(), k = rs(), v = rs(); $(s)?.setAttribute(k, v) }
        else if (op === 6) { const s = rs(), k = rs(), v = rs(); $(s)?.style.setProperty(k, v) }
        else if (op === 7) { const s = rs(), c = rs(), on = r8() !== 0; $(s)?.classList.toggle(c, on) }
        else if (op === 8) { const s = rs(), v = rs(), el = $(s); if (el) el.value = v }
        else if (op === 9) { const s = rs(), on = r8() !== 0, el = $(s); if (el) el.open = on }
        else if (op === 10) {
          const next = location.pathname + rs() + location.hash
          if (next !== location.pathname + location.search + location.hash) history.replaceState(null, "", next)
        } else if (op === 11) {
          const s = rs(), fl = r8(), el = $(s)
          if (el) { el.focus({ preventScroll: (fl & 1) !== 0 }); if (fl & 2) el.select?.() }
        } else if (op === 12) {
          const i = r32()
          $("tbody")?.rows[i]?.querySelector("a")?.focus({ preventScroll: true })
        } else if (op === 13) { $(rs())?.blur() }
        else if (op === 14) {
          const s = rs(), margin = r32(), el = $(s)
          if (el) {
            const { top } = el.getBoundingClientRect()
            if (top < 0 || top + margin > innerHeight) {
              el.focus({ preventScroll: true })
              el.scrollIntoView({ block: "start" })
            }
          }
        } else if (op === 15) {
          const text = rs()
          navigator.clipboard?.writeText(text).catch(() => {})
        } else break
      }
      return true
    }
    const send = (kind, payload, ev) => { write(payload); apply(x.bw_event(h, kind), ev) }
    write(`${location.search}\0${location.hash}\0${dataEl.textContent}`)
    const initSpan = h ? (script.dataset.mode === "packages" ? x.bw_init_pkg(h) : x.bw_init(h)) : 0n
    if (!h || !apply(initSpan)) {
      if (h) x.bw_close(h)
    } else {
      document.addEventListener("click", e => {
        const t = e.target instanceof Element ? e.target.closest("button,[data-part]") : null
        if (!t) return
        const d = t.dataset
        send(1, `${t.id}\0${t.parentElement?.id || ""}\0${d.value || ""}\0${d.part || ""}\0${d.sort || ""}`, e)
      })
      query.addEventListener("input", () => send(2, query.value))
      sortBy.addEventListener("change", () => send(3, sortBy.value))
      for (const sel of document.querySelectorAll("select[data-filter]")) {
        sel.addEventListener("change", () => send(7, `${sel.id}\0${sel.value}`))
      }
      const point = e => {
        const field = e.target instanceof Element ? e.target.closest("#plot") : null
        if (!field) return
        const rect = field.getBoundingClientRect()
        if (rect.width > 0) apply(x.bw_pointer(h, (e.clientX - rect.left) / rect.width), e)
      }
      document.addEventListener("pointerdown", e => {
        const field = e.target instanceof Element ? e.target.closest("#plot") : null
        if (!field) return
        field.setPointerCapture(e.pointerId)
        point(e)
      })
      document.addEventListener("pointermove", point)
      document.addEventListener("pointerout", e => {
        if (e.target instanceof Element && e.target.id === "plot" && e.pointerType === "mouse") send(4, "", e)
      })
      document.addEventListener("keydown", e => {
        const a = document.activeElement instanceof Element ? document.activeElement : null
        const inChoices = a && a.matches(".choices button") ? "1" : "0"
        const mod = e.altKey || e.ctrlKey || e.metaKey ? "1" : "0"
        send(5, `${e.key}\0${a?.id || ""}\0${a?.parentElement?.id || ""}\0${a?.dataset?.value || ""}\0${inChoices}\0${mod}`, e)
      })
      window.addEventListener("hashchange", () => send(6, location.hash))
    }
  }
}
