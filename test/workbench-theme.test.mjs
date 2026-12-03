import test from "node:test"
import assert from "node:assert/strict"
import { readFile, mkdir, writeFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { applyHostReady } from "../openchamber/panel/vendor/theme.js"

// Flexoki light/dark values from installed OpenChamber 2.8.1:
// dist/assets/useAppFontEffects-CPBGYB39.js (g5e/b5e and x5e/w5e).
// SDK names: muted = surface.mutedForeground; mutedSurface = surface.muted.
const palettes = {
  light: {background:"#fffdf4",foreground:"#32302a",muted:"#6a6962",mutedSurface:"#f9f7ee",subtle:"#f7f4ec",elevated:"#f5f3ea",border:"#e6e4db",primary:"#b54f14",primaryForeground:"#fffdf4",hover:"#0000000a",focus:"#b54f1440"},
  dark: {background:"#171515",foreground:"#eeece3",muted:"#8b8a83",mutedSurface:"#121111",subtle:"#1e1d1c",elevated:"#201e1e",border:"#2b2a28d4",primary:"#DA702C",primaryForeground:"#171515",hover:"#ffffff0f",focus:"#DA702C50"},
}
function theme(mode) {
  const t = palettes[mode]
  return {mode,tokens:{...t,elevatedForeground:t.foreground,selection:t.subtle,selectionForeground:t.foreground,active:t.subtle,primaryText:t.primary,warningText:t.primary,errorText:t.primary,successText:t.foreground,infoText:t.foreground,warning:t.primary,error:t.primary,success:t.foreground,info:t.foreground,font:"system-ui",mono:"monospace",radius:"6px"}}
}

const read = name => readFile(new URL(name, import.meta.url), "utf8")
const panelUrl = name => new URL(`../openchamber/panel/${name}`, import.meta.url)
const PROTOTYPE = new URL("../.opencode/work/configuration-ux-redesign/hydrogen/prototype.html", import.meta.url)
const BASE_COLOR_TOKENS = ["bg","muted-surface","subtle","elevated","fg","muted","border","hover","active","selection","selection-fg","focus","primary","primary-fg","primary-text","success","success-text","warning","warning-text","error","error-text","info","info-text","overlay"]
const norm = value => value.toLowerCase().replace(/\s+/g, "")
  .replace(/#([0-9a-f])([0-9a-f])([0-9a-f])(?![0-9a-f])/g, "#$1$1$2$2$3$3")
  .replace(/rgba?\(([^)]+)\)/g, (match, inner) => `rgba(${inner.split(",").map(part => String(+Number(part).toFixed(3))).join(",")})`)
const declarations = block => new Map([...block.matchAll(/(--oc-[a-z-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
const block = (css, header) => {
  const match = css.match(header)
  assert.ok(match, `token block ${header} missing from panel.css`)
  return match[0]
}

test("SDK ready theme mapping preserves semantic pairs across light/dark/light", () => {
  const props = new Map()
  const root = {style:{setProperty:(key,value)=>props.set(key,value)},dataset:{}}
  for (const mode of ["light","dark","light"]) {
    applyHostReady({theme:theme(mode),surface:"panel"},root)
    assert.equal(props.get("--oc-muted"),palettes[mode].muted)
    assert.equal(props.get("--oc-muted-surface"),palettes[mode].mutedSurface)
    assert.equal(props.get("--oc-primary-fg"),palettes[mode].primaryForeground)
    assert.equal(root.style.colorScheme,mode)
    assert.equal(root.dataset.ocTheme,mode)
  }
})

// Shipped-design semantics that do not need a browser: the panel reads host --oc-* tokens
// (no built-in palette in component rules), the dark switch overrides the same base tokens,
// and the 44px / 16px ergonomics are declared for mobile and coarse pointers.
test("shipped oc-* panel reads host tokens only and declares theme switch plus mobile ergonomics", async t => {
  const css = await read(panelUrl("panel.css"))
  const html = await read(panelUrl("index.html"))
  const app = await read(panelUrl("app.js"))

  // Every token the host can inject (vendor/theme.js TOKEN_VARS), collected through the real mapper.
  const hostTokens = new Set()
  for (const mode of ["light", "dark"]) applyHostReady({theme:theme(mode),surface:"panel"},{style:{setProperty:key=>hostTokens.add(key)},dataset:{}})
  const light = declarations(block(css,/^:root \{[\s\S]*?\n\}/m))
  const dark = declarations(block(css,/^html\[data-oc-theme="dark"\] \{[\s\S]*?\n\}/m))
  assert.ok(light.size > 20, "light fallback token block is present")
  assert.ok(dark.size > 20, "dark fallback token block is present")

  // 1. No dangling token: every var(--oc-*) used anywhere is a host token or declared in the fallback blocks.
  const referenced = new Set([...css.matchAll(/var\((--oc-[a-z-]+)/g)].map(m => m[1]))
  const declared = new Set([...light.keys(), ...dark.keys()])
  const dangling = [...referenced].filter(name => !hostTokens.has(name) && !declared.has(name))
  assert.deepEqual(dangling, [], "every --oc-* reference resolves to a host token or a declared fallback")

  // 2. Host tokens take effect: the component rules consume host-injected base tokens directly,
  //    and derived fallbacks are formulas over host tokens (never literal palette colors).
  for (const name of ["--oc-bg","--oc-fg","--oc-muted","--oc-primary"]) {
    assert.ok(hostTokens.has(name), `${name} is a host token`)
    assert.ok(referenced.has(name), `${name} is consumed by the panel styles`)
  }
  for (const [name, value] of light) {
    if (BASE_COLOR_TOKENS.some(base => name === `--oc-${base}`) || ["--oc-font","--oc-mono","--oc-radius","--oc-font-size","--oc-radius-popup"].includes(name)) continue
    if (name.startsWith("--oc-sdk-shadow") || name === "--oc-sdk-highlight") continue
    assert.match(value, /var\(--oc-/, `${name} is derived from host tokens`)
    for (const [, inner] of value.matchAll(/var\((--oc-[a-z-]+)/g)) assert.ok(hostTokens.has(inner) || declared.has(inner), `${name} derives from known token ${inner}`)
  }

  // 3. Theme switch: the dark block overrides every base color token the light fallback defines.
  const lightBase = BASE_COLOR_TOKENS.filter(base => light.has(`--oc-${base}`))
  assert.equal(lightBase.length, BASE_COLOR_TOKENS.length, "light fallback defines every base color token")
  for (const base of lightBase) assert.ok(dark.has(`--oc-${base}`), `dark fallback overrides --oc-${base}`)
  assert.ok(app.includes("applyHostReady(context,document.documentElement)"), "the panel applies the host theme to its root")

  // 4. Component rules carry no built-in palette: no hex colors after the token blocks, and the only
  //    rgb() literal is the switch-knob shadow copied verbatim from the accepted prototype.
  const components = css.slice(css.indexOf("html[data-oc-theme=\"dark\"]"))
  const componentRules = components.slice(components.indexOf("\n}") + 2)
  // Inspect declaration bodies, not selectors such as #add-agent-form (where #add
  // is an ID prefix, not a palette literal). Every declaration stays under the check.
  const componentDeclarations = componentRules.replace(/[^{}]+\{/g, '{')
  assert.doesNotMatch(componentDeclarations, /#[0-9a-f]{3,8}\b/i, "no hex palette colors in component rules")
  const literals = [...componentRules.matchAll(/rgba?\([^)]*\)/g)].map(m => norm(m[0]))
  assert.deepEqual([...new Set(literals)], ["rgba(0,0,0,0.25)"], "only the prototype switch-knob shadow keeps a literal rgb()")

  // 5. Fallback palette equals the accepted prototype palette (compared value by value when present).
  let prototype = null
  try { prototype = await readFile(PROTOTYPE, "utf8") } catch { t.diagnostic("accepted prototype not present in this checkout; palette comparison skipped") }
  if (prototype) {
    const prototypeLight = declarations(block(prototype, /^html\[data-oc-theme="light"\] \{[\s\S]*?\n\}/m))
    const prototypeDark = declarations(block(prototype, /^html\[data-oc-theme="dark"\] \{[\s\S]*?\n\}/m))
    for (const base of BASE_COLOR_TOKENS) {
      const name = `--oc-${base}`
      if (prototypeLight.has(name)) assert.equal(norm(light.get(name)), norm(prototypeLight.get(name)), `light fallback ${name} equals the prototype`)
      if (prototypeDark.has(name)) assert.equal(norm(dark.get(name)), norm(prototypeDark.get(name)), `dark fallback ${name} equals the prototype`)
    }
  }

  // 6. Mobile / coarse-pointer ergonomics (prototype rules, kept verbatim by the generated stylesheet).
  const coarse = block(css, /@media \(max-width: 640px\), \(pointer: coarse\) \{[\s\S]*?\n\}\n/)
  assert.match(coarse, /\.oc-btn, \.oc-btn-xs, \.oc-tab, \.oc-check, \.oc-option, \.oc-rail-item, \.oc-ctx-mobile-toggle \{\s*min-height:44px;/)
  assert.match(coarse, /\.oc-icon-btn, \.oc-combo-toggle \{[^}]*min-height:44px;[^}]*width: 44px;[^}]*height: 44px;/)
  assert.match(coarse, /\.oc-input, \.oc-combo-box, \.oc-combo-input, select\.oc-input \{\s*min-height:44px;/)
  assert.match(coarse, /input,\s*textarea \{\s*font-size:16px;/)
  assert.match(coarse, /details > summary \{\s*min-height:44px;/)
  assert.match(css, /@media\(max-width:559px\)[\s\S]*safe-area-inset-bottom/)

  // 7. The shipped static markup uses those classes and the native <dialog> carriers.
  assert.match(html, /<html lang="zh-CN" data-oc-theme="light">/)
  assert.match(html, /<link rel="stylesheet" href="\.\/panel\.css">/)
  for (const fragment of [
    'role="tablist"', 'id="tab-roles"', 'class="oc-tab"', 'id="tab-settings"',
    'id="ctx-dir-input"', 'class="oc-input"', 'id="toggle-allow-writes"', 'class="oc-check"', 'role="switch"',
    'id="publish-exec-btn"', 'oc-btn-primary', '<dialog id="picker"', '<dialog id="data-dialog"', 'class="oc-modal"',
  ]) assert.ok(html.includes(fragment), `index.html contains ${fragment}`)
  assert.equal((html.match(/<dialog /g) || []).length, 6, "five workbench dialogs plus the add-agent dialog")
  assert.ok(html.includes('<dialog id="add-agent-modal"'), 'the sixth dialog is the existing add-agent form')
})

// Opt-in only: existing local Playwright, no installation or managed host. Computed values
// (contrast, sizes, backdrop) need a real browser; they are NOT verified by the node-only run
// and are asserted here by the shipped markup so the independent browser lane can execute them.
test("actual panel CSS computed colors, contrast and live host palette switches", {
  skip: !process.env.WORKBENCH_PLAYWRIGHT ? "Set WORKBENCH_PLAYWRIGHT to an existing playwright module; no browser auto-install." : false,
  timeout:45000,
}, async t => {
  const {chromium} = await import(pathToFileURL(process.env.WORKBENCH_PLAYWRIGHT).href)
  let browser
  try { browser = await chromium.launch({executablePath:process.env.WORKBENCH_CHROMIUM || "/usr/bin/chromium",headless:true,timeout:12000,args:["--no-sandbox","--disable-dev-shm-usage"]}) }
  catch(error) { t.skip(`Single bounded browser launch unavailable: ${error.message}`); return }
  try {
    const page = await browser.newPage({viewport:{width:960,height:800},colorScheme:"dark"})
    // Real shipped markup (static regions of index.html) with the shipped stylesheet; app.js is not loaded.
    const cssText = await read(panelUrl("panel.css"))
    const markup = (await read(panelUrl("index.html")))
      .replace(/<link rel="stylesheet" href="\.\/panel\.css">/, () => `<style>${cssText}</style>`)
      .replace(/<script[^>]*><\/script>/, "")
    await page.setContent(markup)
    await page.addScriptTag({content:(await read(panelUrl("vendor/theme.js"))).replaceAll("export const ","var ")})
    const evidence = []
    const textItems = ["body","#tab-roles[aria-selected=\"true\"]",".oc-subtitle","#settings-target-id","#toggle-allow-writes","#ctx-dir-input","#preview-generate-btn","dialog.oc-modal","dialog.oc-modal .oc-field-hint"]
    for (const mode of ["light","dark","light"]) {
      await page.evaluate(value=>applyHostReady({theme:value,surface:"panel"},document.documentElement),theme(mode))
      const result = await page.evaluate(selectors=>{
        const rgb = value=>value.match(/[\d.]+/g).map(Number)
        const blend = (fg,bg)=>fg.slice(0,3).map((x,i)=>x*(fg[3]??1)+bg[i]*(1-(fg[3]??1)))
        const background = el=>{
          const c=rgb(getComputedStyle(el).backgroundColor)
          return blend(c,el.parentElement?background(el.parentElement):[255,255,255])
        }
        const lum = c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)
        return selectors.map(selector=>{
          const el=document.querySelector(selector),s=getComputedStyle(el),bg=background(el)
          const a=lum(blend(rgb(s.color),bg)),b=lum(bg)
          return {selector,color:s.color,background:s.backgroundColor,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05),minHeight:s.minHeight,fontSize:s.fontSize,opacity:s.opacity}
        })
      }, [...textItems,"#publish-exec-btn"])
      for (const item of result.filter(x=>x.selector!=="#publish-exec-btn")) assert.ok(item.contrast>=4.5,`${mode} ${item.selector}: ${item.contrast}`)
      // A disabled publish button is dimmed on purpose (prototype .oc-btn:disabled); WCAG 1.4.3 exempts
      // disabled controls, so it is measured and recorded, not gated.
      t.diagnostic(`disabled publish button contrast ${mode}: ${result.find(x=>x.selector==="#publish-exec-btn").contrast.toFixed(2)}`)
      // Density comes from the host: applyHostTheme sets the root to 14px; controls scale in rem.
      assert.equal(await page.evaluate(()=>getComputedStyle(document.body).fontSize),"14px")
      for (const item of result) assert.ok(parseFloat(item.fontSize)>=11,`${mode} ${item.selector} text is at least 11px`)
      const focus = await page.evaluate(()=>{
        const el=document.querySelector("#ctx-dir-input");el.focus()
        return {color:getComputedStyle(el).outlineColor,width:getComputedStyle(el).outlineWidth,scheme:getComputedStyle(document.documentElement).colorScheme}
      })
      assert.equal(focus.scheme,mode)
      assert.equal(focus.width,"2px")
      assert.notEqual(norm(focus.color),"rgba(0,0,0,0)", "focus ring uses the host focus token")
      evidence.push({mode,result,focus})
      if (process.env.WORKBENCH_THEME_EVIDENCE) {
        await mkdir(process.env.WORKBENCH_THEME_EVIDENCE,{recursive:true})
        await page.screenshot({path:resolve(process.env.WORKBENCH_THEME_EVIDENCE,`${mode}.png`)})
      }
    }
    // Native <dialog> dims the page behind it through --oc-overlay (never fully transparent, never opaque).
    await page.evaluate(()=>document.querySelector("#picker").showModal())
    const backdrop = await page.locator("#picker").evaluate(el=>getComputedStyle(el,"::backdrop").backgroundColor)
    assert.ok(Number(backdrop.match(/[\d.]+/g)[3])>0 && Number(backdrop.match(/[\d.]+/g)[3])<1, `dialog backdrop dims: ${backdrop}`)
    // Without host tokens the stylesheet falls back to the accepted prototype palette (light by default, dark by data-oc-theme).
    await page.evaluate(()=>{document.documentElement.removeAttribute("style");document.documentElement.removeAttribute("data-oc-theme")})
    assert.equal(await page.locator("body").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(255, 253, 244)")
    await page.evaluate(()=>{document.documentElement.dataset.ocTheme="dark"})
    assert.equal(await page.locator("body").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(23, 21, 21)")
    // Mobile tap boxes on the shipped markup at 360px: the picker row, the tabs and the directory input.
    await page.setViewportSize({width:360,height:800})
    for(const mode of ["light","dark"]){
      await page.evaluate(value=>applyHostReady({theme:value,surface:"panel"},document.documentElement),theme(mode))
      const metrics=await page.evaluate(()=>{
        const box=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {width:r.width,height:r.height}}
        return {innerWidth,clientWidth:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
          picker:{client:document.querySelector("#picker").clientWidth,scroll:document.querySelector("#picker").scrollWidth},
          refresh:box("#refresh"),tab:box("#tab-roles"),inputFont:parseFloat(getComputedStyle(document.querySelector("#ctx-dir-input")).fontSize)}
      })
      assert.equal(metrics.innerWidth,360)
      for(const [name,size] of [["refresh",metrics.refresh],["tab",metrics.tab]]) assert.ok(size.width>=44&&size.height>=44,`${mode} ${name} tap box ${size.width}x${size.height}`)
      assert.ok(metrics.inputFont>=16,`${mode} directory input font ${metrics.inputFont}`)
      assert.ok(metrics.scrollWidth<=metrics.clientWidth);assert.ok(metrics.picker.scroll<=metrics.picker.client)
      evidence.push({mode,mobile:metrics})
    }
    if (process.env.WORKBENCH_THEME_EVIDENCE) await writeFile(resolve(process.env.WORKBENCH_THEME_EVIDENCE,"computed.json"),JSON.stringify(evidence,null,2))
  } finally {await browser.close()}
})
