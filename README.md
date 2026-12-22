# AIA Simulator

[![Windows installer](https://github.com/VladislavSournine/aia-simulator/actions/workflows/windows.yml/badge.svg)](https://github.com/VladislavSournine/aia-simulator/actions/workflows/windows.yml)

Настільна програма для створення й швидкої перевірки проєктів [MIT App Inventor](https://appinventor.mit.edu) (`.aia`) **без телефона, сервера й акаунта**. Усередині справжній редактор App Inventor (Palette, Designer, Blocks), а поруч симулятор: натиснули «Запустити», і гра вже працює.

![Блоки гри та симулятор поруч](docs/screenshot.png)

> Це незалежний проєкт. Він не є продуктом MIT і не пов'язаний з MIT.

## Зміст

- [Можливості](#можливості)
- [Встановлення](#встановлення)
- [Як користуватися](#як-користуватися)
- [Де зберігаються файли](#де-зберігаються-файли)
- [Що підтримує симулятор](#що-підтримує-симулятор)
- [Обмеження](#обмеження)
- [Для розробників](#для-розробників)
- [Якщо щось не працює](#якщо-щось-не-працює)
- [Ліцензії](#ліцензії)

## Можливості

- **Редактор App Inventor:** дизайн, блоки, медіафайли, кілька екранів, рюкзак, кошик, теки проєктів.
- **Запуск однією кнопкою:** проєкт зберігається й відкривається в симуляторі праворуч від блоків.
- **Налагодження:** поточні значення змінних, журнал подій і помилок, пауза, перезапуск. У режимі «Докладно» видно ще дерево компонентів і їхні властивості.
- **Локальні проєкти:** один проєкт = один звичайний файл `.aia`, який відкриється і в оригінальному App Inventor.
- **Автозбереження,** також під час закриття вікна.
- **20 мов редактора,** типово українська. Панель симулятора лише українською.
- **Захист від зациклення:** нескінченний цикл чи рекурсія зупиняються із записом у журналі.
- **Робота без інтернету.** Виняток: інсталятор для Windows може довантажити WebView2, якщо його немає в системі.

## Встановлення

### Windows

**[⬇ Завантажити AIA Simulator для Windows](https://github.com/VladislavSournine/aia-simulator/releases/latest/download/AIA-Simulator-Setup.exe)**: вхід у GitHub не потрібен, посилання завжди веде на найновішу версію. Запустіть завантажений `AIA-Simulator-Setup.exe`.

Програма не підписана, тому SmartScreen може показати попередження: **Докладніше → Усе одно запустити**. Робіть так лише з файлом, завантаженим із цього репозиторію.

### macOS

Готового файлу для завантаження немає: програму збирають локально, див. [Збірка](#збірка).

## Як користуватися

1. **Створіть проєкт** кнопкою «Новий проект» або **імпортуйте** готовий `.aia` кнопкою з файлом поруч.
2. Розставте компоненти в **Дизайнері**, логіку складіть у **Блоках**.
3. Картинки й звуки додайте кнопкою **«Вивантажити файл…»** у розділі «Медіа».
4. Натисніть **«▶ Запустити»**. Дотик у симуляторі = клік мишею.
5. Після змін у блоках натисніть «Запустити» ще раз.
6. **Експорт:** «Проєкти → Експортувати вибраний проект». Файл з'явиться в «Завантаженнях».

| Кнопка симулятора | Що робить |
| --- | --- |
| Перезапустити | Починає гру спочатку |
| Пауза / Продовжити | Зупиняє час: таймери й рух спрайтів |
| Докладно | Розгортає симулятор на все вікно |
| ✕ | Закриває симулятор |

Вібрація показується позначкою «Вібрація» на екрані симулятора.

Поки програма відкрита, вона стежить за текою «Завантаження»: новий `.aia`, експортований з іншого місця (наприклад, з сайту App Inventor), одразу відкривається в симуляторі. До списку проєктів редактора він при цьому не додається.

## Де зберігаються файли

| Що | Де |
| --- | --- |
| Проєкти | `Документи/AIA Simulator/<Назва>.aia` |
| Експортовані файли | `Завантаження` |
| Налаштування й рюкзак, macOS | `~/Library/Application Support/local.aia.simulator` |
| Налаштування й рюкзак, Windows | `%APPDATA%\local.aia.simulator` |

Щоб перенести проєкти на інший комп'ютер, скопіюйте файли `.aia` в таку саму теку й перезапустіть програму. Назва файлу має починатися з латинської літери й містити лише латинські літери, цифри та `_`.

## Що підтримує симулятор

Редактор показує всі компоненти App Inventor, а симулятор виконує такі:

| Компонент | Події | Методи |
| --- | --- | --- |
| Screen | Initialize | |
| HorizontalArrangement, VerticalArrangement | | |
| Label | | |
| Button | Click, LongClick, TouchDown, TouchUp | |
| TextBox | GotFocus, LostFocus, TextChanged | HideKeyboard, RequestFocus |
| Image | Click | |
| Canvas | Touched, TouchDown, TouchUp, Dragged | Clear, DrawPoint, DrawCircle, DrawLine, DrawText |
| ImageSprite, Ball | Touched, TouchDown, TouchUp, Dragged, EdgeReached, CollidedWith, NoLongerCollidingWith | MoveTo, MoveIntoBounds, Bounce, CollidingWith, PointInDirection, PointTowards |
| Clock | Timer | SystemTime, Now, Year, Month, DayOfMonth, Hour, Minute, Second, Duration |
| Sound | | Play, Stop, Pause, Resume, Vibrate |
| TinyDB | | StoreValue, GetValue, GetTags, ClearTag, ClearAll |
| Notifier | AfterChoosing, AfterTextInput, ChoosingCanceled, TextInputCanceled | ShowAlert, ShowMessageDialog, ShowChooseDialog, ShowTextDialog, LogInfo, LogWarning, LogError |

**Блоки:** більшість блоків керування, логіки, математики, тексту, списків і кольорів, а також змінні (глобальні й локальні) та процедури. Точний перелік: [`src/engine/interpreter.ts`](src/engine/interpreter.ts), компоненти й властивості: [`src/engine/schema.ts`](src/engine/schema.ts).

Про все непідтримуване програма попереджає в журналі одразу після запуску.

## Обмеження

- Запускається лише перший екран, переходу між екранами немає.
- Події для «будь-якого компонента» (Any component) не спрацьовують.
- Словники, матриці, карти, датчики, камера, мережа та інші компоненти поза таблицею в симуляторі не працюють. У проєкті вони зберігаються.
- Розширення `.aix`, шаблони й імпорт зі сховища App Inventor не підтримуються.
- APK не збирається: для цього експортуйте `.aia` і відкрийте його в оригінальному App Inventor.
- Вигляд і швидкість можуть трохи відрізнятися від справжнього телефона, тож перед публікацією перевіряйте і на ньому.
- Частина написів редактора англійською, бо в самому App Inventor немає перекладу.

## Для розробників

### Технології

[Tauri 2](https://tauri.app) (Rust), TypeScript, Vite, Vitest. Редактор: MIT App Inventor (GWT і Blockly), заздалегідь скомпільований у `public/editor`, тому для звичайної збірки Java **не потрібна**.

### Потрібно мати

- [Node.js](https://nodejs.org) 24 або новіший
- [Rust](https://rustup.rs), стабільна версія
- системні залежності Tauri: [список для кожної ОС](https://tauri.app/start/prerequisites/)

### Запуск і тести

```sh
git clone https://github.com/VladislavSournine/aia-simulator.git
cd aia-simulator
npm ci
npx tauri dev          # програма з автооновленням

npm test               # тести TypeScript
npm run typecheck      # перевірка типів
cd src-tauri && cargo test
```

`npm run dev` відкриває інтерфейс у браузері. Проєкти там живуть лише в пам'яті й зникають після оновлення сторінки.

### Збірка

```sh
npx tauri build --bundles app    # macOS: src-tauri/target/release/bundle/macos/AIA Simulator.app
npx tauri build --bundles nsis   # Windows: src-tauri\target\release\bundle\nsis\*.exe
```

На GitHub інсталятор для Windows збирається після кожного push: [`windows.yml`](.github/workflows/windows.yml). Ці збірки лише перевіряють код; файл з них доступний у розділі Artifacts після входу в GitHub.

### Нова версія для всіх

1. Змініть `version` у `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` і `package.json`, наприклад на `0.2.0`, і закомітьте.
2. Поставте тег і відправте його:
   ```sh
   git tag v0.2.0
   git push origin main v0.2.0
   ```
3. Приблизно за 6 хвилин інсталятор з'явиться в [Releases](https://github.com/VladislavSournine/aia-simulator/releases), і посилання «Завантажити» почне віддавати нову версію. Якщо тег не збігається з версією, збірка зупиниться з поясненням.

### Будова

```
src/engine/      читання .aia, виконання блоків, компоненти, віртуальний час; без інтерфейсу
src/ui/          панель симулятора й «телефон»
src/editor/      сховище проєктів, яке замінює редактору сервер App Inventor
src-tauri/       вікно, файли на диску, системні діалоги, стеження за «Завантаженнями»
public/editor/   скомпільований редактор App Inventor, вручну не редагувати
editor/          правки до App Inventor (appinventor.patch), стилі та скрипт збірки
tests/           тести й приклад гри
docs/            контракти модулів і дизайн-система
```

Як це працює: редактор відкрито у вбудованому фреймі, а замість сервера він викликає `window.aiaStore` (`src/editor/store.ts`), який читає й пише `.aia` через команди Rust. «Запустити» передає той самий архів рушію симулятора. Докладніше: [`docs/contract.md`](docs/contract.md), [`docs/design/system.md`](docs/design/system.md).

### Безпека

Файл `.aia` може прийти від кого завгодно, тому:

- вбудовані скрипти й `eval` заборонені політикою вмісту (CSP);
- блоки виконує власний інтерпретатор, а не згенерований JavaScript;
- кількість і розмір файлів в архіві обмежені, небезпечні імена відхиляються;
- Rust приймає лише назви проєктів, а не довільні шляхи.

### Перезбірка редактора

Потрібна лише після змін у `editor/`. Знадобляться JDK 11 і [Apache Ant](https://ant.apache.org).

```sh
git clone https://github.com/mit-cml/appinventor-sources.git
cd appinventor-sources
git checkout 7109052
git apply ../aia-simulator/editor/appinventor.patch
cd ../aia-simulator
# старий public/editor спершу приберіть
JAVA_HOME=<шлях до JDK 11> node editor/build.mjs ../appinventor-sources <шлях до ant>
```

### Як додати компонент у симулятор

1. Опишіть властивості, події та методи в `src/engine/schema.ts`.
2. Додайте поведінку в `src/engine/runtime.ts`, а вигляд у `src/ui/phone.ts`.
3. Напишіть тест у `tests/`. Еталон поведінки: вихідний код App Inventor.

## Якщо щось не працює

| Проблема | Що зробити |
| --- | --- |
| Проєкти не зберігаються на Mac | Системні параметри → Приватність і безпека → Файли та папки: дозвольте програмі «Документи» й «Завантаження» |
| Проєкту немає у списку | Перевірте теку `Документи/AIA Simulator` і назву файлу, загляньте в кошик редактора |
| «Схоже на нескінченний цикл» | У блоках є цикл без кінця: виправте умову й перезапустіть |
| Блок або компонент не діє | Подивіться в журнал: можливо, симулятор його не підтримує |
| Немає звуку | Перевірте, чи є файл у «Медіа» і чи вказано його у властивості Source |

Знайшли помилку? Створіть [issue](https://github.com/VladislavSournine/aia-simulator/issues) й додайте `.aia`, на якому вона повторюється.

## Ліцензії

- Редактор у `public/editor`, іконки компонентів і кольори походять з [MIT App Inventor](https://github.com/mit-cml/appinventor-sources), © MIT, [Apache License 2.0](public/editor/LICENSE). Зміни до редактора: [`editor/appinventor.patch`](editor/appinventor.patch). Докладно: [NOTICE](NOTICE).
- Для власного коду цього репозиторію ліцензію ще не визначено.
