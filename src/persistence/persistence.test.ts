import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from './serialize';
import { addComponent, addJunction, addText, addWirePath, createComponent, emptyDoc } from '../editor/tools/docOps';
import { resolveSymbol } from '../library/registry';
import { generateIcSymbol } from '../library/custom/icGenerator';
import { sanitizeSvgDocument, sanitizeFragment } from '../library/custom/svgSanitize';
import { buildExportSvg } from '../export/exporters';
import { THEMES } from '../editor/renderer/themes';
import { DEFAULT_SETTINGS } from '../store/editorStore';

function sampleDoc() {
  let doc = emptyDoc();
  const r = resolveSymbol('resistor_us');
  const c = createComponent(doc, r, { x: 0, y: 0 }, 90, true);
  doc = addComponent(doc, c, r);
  const ic = generateIcSymbol({ id: 'ic_custom1', name: 'ESP32', refPrefix: 'U', pins: [{ number: '1', name: 'EN', side: 'left' }] });
  const u = createComponent(doc, ic, { x: 200, y: 0 });
  doc = addComponent(doc, u, ic);
  doc = addWirePath(doc, [{ x: 0, y: 30 }, { x: 0, y: 60 }, { x: 100, y: 60 }]).doc;
  doc = addJunction(doc, { x: 0, y: 60 });
  doc = addText(doc, { x: 50, y: 80 }, 'Hello & <world>', 'text').doc;
  return doc;
}

describe('project serialization', () => {
  it('round-trips without losing data', () => {
    const doc = sampleDoc();
    const json = serializeProject(doc, { ...DEFAULT_SETTINGS, theme: 'kicad' }, null);
    const parsed = parseProject(json);
    expect(parsed.settings.theme).toBe('kicad');
    expect(parsed.doc.components).toEqual(doc.components);
    expect(parsed.doc.wires).toEqual(doc.wires);
    expect(parsed.doc.junctions).toEqual(doc.junctions);
    expect(parsed.doc.texts).toEqual(doc.texts);
    expect(Object.keys(parsed.doc.symbols)).toEqual(['ic_custom1']);
    expect(parsed.doc.symbols.ic_custom1.pins).toEqual(doc.symbols.ic_custom1.pins);
  });
  it('is versioned, human-readable and records pin attachments', () => {
    const json = serializeProject(sampleDoc(), DEFAULT_SETTINGS, null);
    const raw = JSON.parse(json);
    expect(raw.format).toBe('schematic-lite');
    expect(raw.version).toBe(1);
    expect(json).toContain('\n  "components"');
    expect(raw.wires[0].attach.a.pin).toBeDefined();
  });
  it('rejects foreign or future files', () => {
    expect(() => parseProject('{"hello":1}')).toThrow(/not an EIM Circuit Studio project file/);
    expect(() => parseProject('{"format":"schematic-lite","version":99}')).toThrow(/newer version/);
    expect(() => parseProject('nope')).toThrow(/JSON/);
  });
  it('neutralises malicious content', () => {
    const evil = JSON.stringify({
      format: 'schematic-lite',
      version: 1,
      components: [{ id: '"><script>alert(1)</script>', symbolId: 'x"y', x: '"/><script>', rotation: 45 }],
      symbols: { bad: { id: 'bad', body: '<script>alert(1)</script><rect onload="alert(1)" width="5" height="5"/>' } },
    });
    const p = parseProject(evil);
    expect(p.doc.components[0].id).not.toContain('<');
    expect(p.doc.components[0].x).toBe(0);
    expect([0, 90, 180, 270]).toContain(p.doc.components[0].rotation);
    expect(p.doc.components[0].symbolId).not.toContain('"');
    expect(p.doc.symbols.bad.body).not.toMatch(/script|onload/);
    expect(p.doc.symbols.bad.body).toContain('<rect');
  });
});

describe('SVG sanitiser', () => {
  it('removes scripts, handlers, foreignObject and external references', () => {
    const s = sanitizeSvgDocument(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" onload="x()">
        <script>alert(1)</script>
        <foreignObject><div>hi</div></foreignObject>
        <style>.a{fill:red}</style>
        <rect class="a" width="10" height="10" onclick="x()"/>
        <image href="https://evil.example/x.png"/>
        <a href="javascript:alert(1)"><circle r="2"/></a>
        <path id="p" d="M0 0L10 10" style="fill:url(https://evil.example/#x)"/>
        <use href="#p"/>
      </svg>`,
      'pre-',
    );
    expect(s.inner).not.toMatch(/script|onclick|foreignObject|evil|javascript/);
    expect(s.inner).toContain('fill:red'); // class styles inlined
    expect(s.inner).toContain('id="pre-p"');
    expect(s.inner).toContain('href="#pre-p"');
    expect(s.viewBox).toEqual({ x: 0, y: 0, w: 20, h: 10 });
  });
  it('rejects non-SVG input', () => {
    expect(() => sanitizeSvgDocument('<html></html>')).toThrow();
    expect(sanitizeFragment('<line x1="0" y1="0" x2="1" y2="1"/>')).toContain('<line');
  });
});

describe('export', () => {
  const getSym = (id: string, doc = sampleDoc()) => resolveSymbol(id, doc.symbols);
  it('produces a standalone, cropped SVG without editor decorations', () => {
    const doc = sampleDoc();
    const res = buildExportSvg(doc, {
      theme: THEMES.monochrome,
      getSym: (id) => getSym(id, doc),
      background: 'white',
      padding: 20,
      includeRefImage: false,
      refImage: null,
    })!;
    expect(res.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(res.svg).toContain('<defs><g id="sym-resistor_us"');
    expect(res.svg).toContain('Hello &amp; &lt;world&gt;');
    expect(res.svg).not.toMatch(/data-id|grid|pattern/);
    expect(res.width).toBeGreaterThan(200);
    expect(res.width).toBeLessThan(400);
  });
  it('returns null for an empty document', () => {
    expect(
      buildExportSvg(emptyDoc(), { theme: THEMES.monochrome, getSym: resolveSymbol, background: 'transparent', padding: 0, includeRefImage: false, refImage: null }),
    ).toBeNull();
  });
});
