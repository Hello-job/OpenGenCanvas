package skillruntime

import (
	"context"
	"encoding/json"
)

// Probe the selected immutable image instead of trusting claims in a skill.
func (s Sandbox) Capabilities(ctx context.Context) (map[string]any, error) {
	result, err := s.Run(ctx, Input{Language: "python", Source: `
import importlib.util,json,os,shutil
from pathlib import Path
modules=['numpy','PIL','scipy','cv2','yaml','pptx','playwright','imageio_ffmpeg','skia','librosa',
 'soundfile','pyloudnorm','pedalboard','matplotlib','faster_whisper']
installed={name:importlib.util.find_spec(name) is not None for name in modules}
weights=Path(os.environ.get('WHISPER_MODEL_DIR','/missing'))
print(json.dumps({
 'pythonLibraries':installed,
 'tools':{name:shutil.which(name) is not None for name in
          ['python3','node','ffmpeg','ffprobe','chromium','blender']},
 'speechRecognition':installed['faster_whisper'] and all(
     (weights/name).is_file() for name in ['model.bin','config.json','tokenizer.json','vocabulary.txt'])}))
`})
	if err != nil {
		return nil, err
	}
	var value map[string]any
	if result.Error != "" || result.ExitCode != 0 || json.Unmarshal([]byte(result.Stdout), &value) != nil {
		return nil, ErrExecution
	}
	value["image"] = result.Image
	return value, nil
}
