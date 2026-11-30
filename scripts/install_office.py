from argparse import ArgumentParser
from hashlib import sha256
from json import dumps, loads
from pathlib import Path, PurePosixPath
from re import DOTALL, search
from shutil import copyfileobj
from tarfile import open as open_tar
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile


REVISION = '7583158067fb0c9bdb312cbdc76d4f9fa32ef6c9'
ARCHIVE = f'https://codeload.github.com/fernfei/OnlyofficePersonal/tar.gz/{REVISION}'
DIGEST = '4fb81ad3b3ed6709176213bb873ecd91adb80b5fd5f30e535d78568367e424a2'
BUILD = '9.3.0.133-24e34b4f401d86dfb31def637358e2fa'
DESTINATION = Path(__file__).resolve().parents[1] / 'site' / 'vendor' / 'onlyoffice-9.3'
ENTRY = 'web-apps/apps/api/documents/api.js'
COMMON_FONTS = frozenset((
    'Arial', 'Calibri', 'Cambria', 'Caladea', 'Carlito', 'Times New Roman', 'Courier New',
    'Liberation Serif', 'Liberation Sans', 'Liberation Mono', 'DejaVu Sans', 'DejaVu Serif',
    'Noto Sans', 'Aptos', 'Segoe UI', 'Georgia', 'Verdana', 'Tahoma', 'Helvetica',
    'Wingdings', 'Webdings', 'Symbol', 'OpenSymbol',
))


def install(archive, staging):
    checksum = sha256()
    with archive.open('rb') as source:
        for chunk in iter(lambda: source.read(1024 ** 2), b''):
            checksum.update(chunk)
    if checksum.hexdigest() != DIGEST:
        raise SystemExit('The ONLYOFFICE archive did not match its pinned checksum.')

    with open_tar(archive, 'r|gz') as bundle:
        for member in bundle:
            parts = PurePosixPath(member.name).parts
            if not member.isfile() or '..' in parts:
                continue
            if parts[1:3] == (BUILD, 'vendor') and len(parts) > 3:
                relative = Path(*parts[3:])
            elif parts[1:] == ('LICENSE.txt',):
                relative = Path('LICENSE.txt')
            else:
                continue
            destination = staging / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            with bundle.extractfile(member) as source, destination.open('wb') as target:
                copyfileobj(source, target)
    if not (staging / ENTRY).is_file():
        raise SystemExit('The ONLYOFFICE editor entry point is missing from the archive.')


def configure_runtime(runtime):
    policy_script = b'<script src="/js/office-ephemeral.js"></script>'
    for page in (runtime / 'web-apps' / 'apps').rglob('*.html'):
        content = page.read_bytes()
        if b'function registerServiceWorker()' not in content or policy_script in content:
            continue
        content = content.replace(b'<head>', b'<head>' + policy_script, 1)
        content = content.replace(
            b'function registerServiceWorker(){if(',
            b'function registerServiceWorker(){if(false && ',
            1,
        )
        page.write_bytes(content)
    fonts_file = runtime / 'sdkjs' / 'common' / 'AllFonts.js'
    hook = b'\nwindow.toolhubInstallFonts?.();\n'
    fonts = fonts_file.read_bytes()
    if not fonts.endswith(hook):
        fonts_file.write_bytes(fonts + hook)
    files = loads(search(rb'window\["__fonts_files"\] = (\[.*?\]);', fonts, flags=DOTALL).group(1))
    families = loads(search(rb'window\["__fonts_infos"\] = (\[.*?\]);', fonts, flags=DOTALL).group(1))
    common_files = {files[index] for family, *styles in families if family in COMMON_FONTS
                    for index in styles[::2] if index >= 0}
    (runtime / 'offline-fonts.json').write_text(dumps(sorted(common_files)), encoding='utf-8')
    converter = runtime / 'sdkjs' / 'common' / 'wasm' / 'x2t' / 'x2t_helper.js'
    source = converter.read_bytes()
    before = b'X2TConverter.prototype.fetchFonts = async function () {\n        let that = this;'
    after = before + b'\n        if (!Array.isArray(window.AscFonts?.g_font_infos)) return;'
    if after not in source:
        converter.write_bytes(source.replace(before, after, 1))
    (runtime / 'themes.json').write_text('[]\n', encoding='utf-8')
    with ZipFile(Path(__file__).with_name('office-themes.zip')) as themes:
        themes.extractall(runtime / 'sdkjs' / 'slide' / 'themes')
    with ZipFile(Path(__file__).with_name('office-dictionaries.zip')) as dictionaries:
        dictionaries.extractall(runtime / 'dictionaries')



def main():
    parser = ArgumentParser(description='Install the pinned static ONLYOFFICE runtime')
    parser.add_argument('--archive', type=Path)
    args = parser.parse_args()
    if (DESTINATION / ENTRY).is_file():
        configure_runtime(DESTINATION)
        print(f'ONLYOFFICE is already installed in {DESTINATION}.')
        return
    with TemporaryDirectory(dir=DESTINATION.parent) as folder:
        root = Path(folder)
        archive = args.archive or root / 'onlyoffice.tar.gz'
        if args.archive is None:
            print('Downloading the pinned ONLYOFFICE browser build.', flush=True)
            with urlopen(ARCHIVE, timeout=120) as source, archive.open('wb') as target:
                copyfileobj(source, target)
        staging = root / 'runtime'
        install(archive, staging)
        configure_runtime(staging)
        staging.rename(DESTINATION)
    print(f'ONLYOFFICE is installed in {DESTINATION}.')


if __name__ == '__main__':
    main()
