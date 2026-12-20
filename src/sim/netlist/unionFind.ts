/**
 * Disjoint sets over string keys with path compression. Shared by the electrical netlist
 * (src/sim/netlist) and the LTspice importer's connectivity check (re-exported there).
 */
export class UnionFind {
  private p = new Map<string, string>();
  add(k: string) {
    if (!this.p.has(k)) this.p.set(k, k);
    return k;
  }
  find(k: string): string {
    this.add(k);
    let r = k;
    while (this.p.get(r) !== r) r = this.p.get(r)!;
    let c = k;
    while (c !== r) {
      const n = this.p.get(c)!;
      this.p.set(c, r);
      c = n;
    }
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(ra, rb);
  }
}
