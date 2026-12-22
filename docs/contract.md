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

# Контракт редактора

Редактор: справжній App Inventor (GWT) у `<iframe src="editor/index.html">`. Замість сервера він
викликає `window.aiaStore`; правки до нього лежать у `editor/appinventor.patch`.

## Диск
Один проєкт = один файл `Документи/AIA Simulator/<Назва>.aia`. Налаштування й рюкзак: тека налаштувань програми.
```ts
interface Disk {
  list(): Promise<{ name, created, modified }[]>
  read(name): Promise<Uint8Array>
  write(name, bytes, create): Promise<void>  // create: помилка, якщо файл уже є
  remove(name): Promise<void>
  pref(key): Promise<string>                 // "" якщо немає
  setPref(key, value): Promise<void>
  exportFile(name, bytes): Promise<string>   // у Downloads; повертає ім'я файлу
}
```

## `aiaStore` (усе через рядки й числа, бо викликає Java)
`projects, create, copy, remove, files, text, base64, save, addScreen, deleteFile, settings, storeSettings,
fileUrl, upload, download, pref, setPref, run`

Приклад: `save(id, "src/appinventor/ai_a/Gra/Screen1.bky", "<xml/>")` повертає час зміни **після** запису на диск.

## Помилки
- Диск не записав: `save` відхиляється, редактор показує помилку й повторює спробу; зміни лишаються в пам'яті.
- Імпорт не `.aia`: відповідь `NOT_PROJECT_ARCHIVE`. Назва вже зайнята (без огляду на регістр): помилка.
- Невідомий файл чи проєкт: відхилення з текстом.

### Мови й безпека редактора

- Мова береться з налаштувань редактора (`GeneralSettings.LastLocale`), типово `uk`; перемикач у верхній панелі. Є всі мови App Inventor, крім російської.
- CSP `script-src 'self'`: ні вбудованих скриптів, ні `eval`. JSON у редакторі читати лише через `JSONParser.parseStrict`.
- Імена файлів з `<`, `>`, `"` чи керівними знаками відхиляються під час імпорту й додавання.
- Нескінченний цикл або рекурсія: запис у журналі, усі таймери гри зупиняються до перезапуску.

## Сайт (браузер без Tauri)

```ts
interface Shelf {                       // що вміє сховище браузера
  get<T>(key): Promise<T | undefined>
  put(key, value): Promise<void>
  delete(key): Promise<void>
  keys(): Promise<string[]>
}
shelfDisk(shelf, save): Disk            // проєкти: "project/<Назва>" → { bytes, created, modified }; налаштування: "pref/<ключ>"
indexedShelf(): Shelf                   // IndexedDB "aia-simulator", сховище "files"
```

Приклад: `write("Gra", bytes, true)`, потім новий `shelfDisk` на тому ж `Shelf` → `list()` дає `[{ name: "Gra", … }]`.
Експорт на сайті: браузер завантажує файл, `exportFile` повертає його ім'я.

Помилки: `write(…, create: true)` для наявного проєкту, `read` невідомого: відхилення з текстом.
IndexedDB недоступний (приватне вікно деяких браузерів): проєкти живуть лише до закриття сторінки, редактор попереджає.
