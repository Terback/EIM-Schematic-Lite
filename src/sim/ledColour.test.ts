// LED colour: the simulated colour (forward voltage, glow) follows the colour the LED is drawn in.
// A value naming another colour is a warning, never silently ignored.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { ComponentInstance } from '../types';
import { simulateDc } from './analyze';
import { circuit, getSym, id } from './testkit';

function led(symbolId: string, value: string, patch: Partial<ComponentInstance> = {}) {
  const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '330').part(symbolId, 'D1', value, patch);
  const [a, k] = symbolId === 'led' ? ['A', 'K'] : ['1', '2'];
  b.net('IN', 'V1.+', 'R1.1').net('LA', 'R1.2', `D1.${a}`).net('GND', 'V1.-', `D1.${k}`);
  const res = simulateDc(b.doc, getSym);
  return { colour: res.compiled.parts.get(id('D1'))?.led?.colour, warn: res.diagnostics.filter((d) => d.code === 'sim-led-colour').map((d) => d.message) };
}

describe('LED colour: drawing and model agree', () => {
  it('schematic LED: the value names the colour when no colour is set (outline artwork)', () => {
    expect(led('led', 'Red')).toEqual({ colour: 'Red', warn: [] });
  });
  it('a colour setting that matches the value: no warning', () => {
    expect(led('led', 'Yellow', { color: '#fdd835' })).toEqual({ colour: 'Yellow', warn: [] });
  });
  it('drawn yellow, value Red: simulated as drawn, with a warning', () => {
    const r = led('led', 'Red', { color: '#fdd835' });
    expect(r.colour).toBe('Yellow');
    expect(r.warn).toEqual(['D1 is drawn Yellow but its value says Red: simulated as Yellow (the colour shown).']);
  });
  it('a colour without a colour word in the value: the colour shown', () => {
    expect(led('led', 'LED', { color: '#43a047' })).toEqual({ colour: 'Green', warn: [] });
  });
  it('breadboard LED: drawn red by default, so a value of Yellow warns', () => {
    expect(led('bb-led', '')).toEqual({ colour: 'Red', warn: [] });
    expect(led('bb-led', 'Red')).toEqual({ colour: 'Red', warn: [] });
    const r = led('bb-led', 'Yellow');
    expect(r.colour).toBe('Red');
    expect(r.warn[0]).toMatch(/drawn Red but its value says Yellow/);
    expect(led('bb-led', 'Yellow', { color: '#fdd835' })).toEqual({ colour: 'Yellow', warn: [] });
  });
});
