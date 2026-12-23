// jsdom chưa có các thứ này.
Element.prototype.scrollIntoView ??= () => {}
Element.prototype.animate ??= () => ({ cancel() {} }) as Animation
Element.prototype.getAnimations ??= () => []
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
globalThis.DOMRect ??= function (x = 0, y = 0, width = 0, height = 0) { return { x, y, width, height, left: x, top: y, right: x + width, bottom: y + height } } as unknown as typeof DOMRect
