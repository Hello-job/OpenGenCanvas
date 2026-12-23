"""Download and verify immutable ASR weights at build time, never during a job."""
import hashlib
from pathlib import Path
import time
import urllib.request

REVISION = 'ebe41f70d5b6dfa9166e2c581c45c9c0cfc57b66'
FILES = {
    'model.bin': 'd01c3014881c9c6f3133c182f3d2887eb6ca1c789a7538c5c007196857a0a6a9',
    'config.json': '56a6d8110d311f19c8f0471e562832c7527f146b567275bfca59fcf7c184da9a',
    'tokenizer.json': 'fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab',
    'vocabulary.txt': '34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913',
    'README.md': 'b922acef3616e27b1d416260b63ba7114c732f0315012006781af2da69cd1ebf',
}
root = Path('/opt/whisper-base')
root.mkdir(parents=True, exist_ok=True)
for name, expected in FILES.items():
    url = f'https://huggingface.co/Systran/faster-whisper-base/resolve/{REVISION}/{name}'
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response:
                data = response.read(160 * 1024 * 1024)
            if hashlib.sha256(data).hexdigest() != expected:
                raise ValueError(f'Weight checksum mismatch: {name}')
            (root / name).write_bytes(data)
            print(f'Verified {name}', flush=True)
            break
        except Exception:
            if attempt == 2:
                raise
            time.sleep(2)
