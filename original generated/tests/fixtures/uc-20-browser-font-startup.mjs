// This test-only browser API surface prevents bundled font loading during
// controller tests that use no text layers. Presentation geometry, rendering,
// and hotspot behavior still execute in the real application modules.
class TestFontFace {
  constructor(family, source, descriptors) {
    this.family = family;
    this.source = source;
    this.descriptors = descriptors;
  }

  load() {
    return Promise.resolve(this);
  }
}

globalThis.FontFace = TestFontFace;
globalThis.document = { fonts: { add() {} } };
