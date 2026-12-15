# Релизы

Скачать установщик: **[GitHub Releases →](https://github.com/aenesmeiyo/obhod/releases/latest)**

| Файл | Размер | SHA-256 |
| --- | --- | --- |
| `Obhod-Setup-1.0.6.exe` | 116,2 МБ | `2E0B54975D074C4A875F2C35C08CB41BDE7BE8F5BD082EC881173C7DA119CA79` |
| `Obhod-Setup-1.0.5.exe` | 116,2 МБ | `BA06BB4A21DA25C81C5AEA1211418BF26AAC940152AD52C78EE6E4A46E46AEC8` |
| `Obhod-Setup-1.0.4.exe` | 116,2 МБ | `40BC1EE91A63D48F3C0E294E91028313944FEE96D2BD187A2E618A20E283980E` |
| `Obhod-Setup-1.0.3.exe` | 115,9 МБ | `9CC0AC294DD5301AB5A3A6472020E879F420F66139E5AEB530261BDF224AFD6F` |
| `Obhod-Setup-1.0.2.exe` | 115,9 МБ | `1D57ED766BFF33AA6EEDF02250797AB0071C8CEBA3C6E0A64AD7A55E1D423C9B` |
| `Obhod-Setup-1.0.1.exe` | 115,9 МБ | `6A80F3B7EC41A2BDA6D087FB1AA255491029345C41598DE887B4ED6E43CC647A` |
| `Obhod-Setup-1.0.0.exe` | 115,9 МБ | `B10636E4727652DB65F7F891A3FFA35A3BD56C6BF00E494AD6A5F24B602E8785` |

> Установщик — это один self-contained `.exe` с NSIS. Отдельные файлы приложения не нужны.

## Почему `.exe` не лежит в git

GitHub отклоняет файлы больше 100 МБ, а установщик Electron занимает ~116 МБ. Поэтому бинарники
прикрепляются к **GitHub Releases**, а не коммитятся в репозиторий. Это стандартная практика для
desktop-приложений: релиз — та самая «папка со сборкой», откуда можно скачать `.exe`.

Контрольные суммы и заметки к версиям хранятся здесь, в папке `releases/`.

## Проверка файла

```powershell
Get-FileHash .\Obhod-Setup-1.0.6.exe -Algorithm SHA256
# 2E0B54975D074C4A875F2C35C08CB41BDE7BE8F5BD082EC881173C7DA119CA79
```
