# Установка через WinGet

Русский | [English](WINGET.en.md)

Идентификатор пакета: `DmitrBrvsk.OWAWidget`. После принятия пакета в каталог Microsoft:

```powershell
winget install --id DmitrBrvsk.OWAWidget --exact
winget upgrade --id DmitrBrvsk.OWAWidget --exact
```

Выбирается установщик x64 или ARM64. Установка выполняется для текущего пользователя, как и при скачивании NSIS-установщика с GitHub. Обновление использует тот же идентификатор установленного приложения и сохраняет настройки.

## Подготовка и публикация релиза (для мейнтейнера)

1. Соберите новый стабильный релиз с новой версией в `package.json`. Windows CI создаст манифесты из **реальных** x64 и ARM64 установщиков и упакует их в `OWA-Widget-WinGet-<version>.zip`. Контрольные суммы SHA-256 рассчитываются до публикации, после сборки установщиков. Если WinGet доступен на runner, CI также запустит его валидатор.
2. После публикации релиза распакуйте ZIP. Файлы находятся в `manifests/d/DmitrBrvsk/OWAWidget/<version>/`. Проверьте оба URL и хеши с опубликованными файлами; выполните:
   ```powershell
   winget validate --manifest .\manifests\d\DmitrBrvsk\OWAWidget\<version>
   ```
3. Создайте PR в [microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs) с этими тремя файлами в той же структуре каталогов. Инструкция: [Microsoft — публикация манифеста](https://learn.microsoft.com/windows/package-manager/package/repository). Только после проверки и добавления в каталог команды установки по ID начнут работать.
4. На следующем релизе повторите шаги с новым номером версии. Не заменяйте установщики уже принятой версии: изменение бинарника делает опубликованный SHA-256 недействительным.

Локальная подготовка после `yarn dist`: `yarn winget:manifest`. Скрипт только читает файлы в `release` и генерирует YAML, не публикует PR и не требует токенов. Публичный каталог не обновляется самим выпуском GitHub Release.
