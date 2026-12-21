# Контракт ядра симулятора

Еталон поведінки: `mit-cml/appinventor-sources` (Canvas.java, Sprite.java, Clock.java, Sound.java, runtime.scm).

## API
```ts
loadProject(bytes: Uint8Array): Project
// Project { name, screens: Screen[], assets: Map<string, Uint8Array> }
// Screen  { name, root: ComponentNode, blocks: Block[] }

new Runtime(screen, { random?, storage?, onEffect? })
runtime.issues            // непідтримувані компоненти, властивості, події, блоки (до запуску)
runtime.setSize(name, w, h)   // розміри, які виміряв інтерфейс
runtime.start()           // глобальні змінні, потім Screen.Initialize
runtime.advance(ms)       // віртуальний час: Clock і рух спрайтів
runtime.fire(component, event, args)
runtime.touchDown/touchMove/touchUp(canvas, x, y)
runtime.get(component, property); runtime.globals
```
Ефекти: `sound`, `vibrate`, `alert`, `dialog`, `draw`, `event`, `error`.

## Приклад
`MoyaGra_u12.aia`: після `ButtonStart.Click` і дотику до кота `global baly = 1`,
`Label1.Text = "Бали: 1"`, ефекти `sound miau.mp3` та `vibrate 100`.

## Помилки
- Не zip або немає `.scm`: `loadProject` кидає `ProjectError`.
- Непідтримуване: потрапляє в `issues`; якщо виконання дійшло до нього, ефект `error`.
- Помилка в блоці: обробник зупиняється, ефект `error`, програма працює далі.
- Нескінченний цикл: зупиняється лімітом кроків, ефект `error`.
