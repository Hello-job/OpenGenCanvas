import json, os, subprocess, sys
from pathlib import Path
from faster_whisper import WhisperModel

opts=json.loads(sys.argv[1]); source='/workspace/inputs/media'
probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-of','json',source],timeout=15))
if not any(s.get('codec_type')=='audio' for s in probe.get('streams',[])):raise ValueError('media_has_no_audio')
duration=float(probe['format']['duration']);start=opts.get('startSeconds',0)
if start>=duration:raise ValueError('start_outside_media')
span=min(opts.get('durationSeconds') or 30,duration-start)
subprocess.run(['ffmpeg','-v','error','-ss',str(start),'-i',source,'-t',str(span),'-vn','-ac','1','-ar','16000',
                '-c:a','pcm_s16le','/workspace/tmp/speech.wav'],check=True,timeout=25)
model=WhisperModel(os.environ['WHISPER_MODEL_DIR'],device='cpu',compute_type='int8',cpu_threads=2,
                   num_workers=1,local_files_only=True)
segments,info=model.transcribe('/workspace/tmp/speech.wav',language=opts.get('language') or None,
                               beam_size=3,vad_filter=True,condition_on_previous_text=False)
rows=[{'start':round(start+s.start,3),'end':round(min(start+s.end,start+span),3),'text':s.text.strip()} for s in segments if s.text.strip()]
def stamp(value):
    ms=round(value*1000);s,ms=divmod(ms,1000);m,s=divmod(s,60);h,m=divmod(m,60)
    return f'{h:02d}:{m:02d}:{s:02d},{ms:03d}'
report={'engine':'faster-whisper-base','language':info.language,'languageProbability':info.language_probability,
        'startSeconds':start,'endSeconds':start+span,'durationSeconds':duration,'complete':start+span>=duration,
        'automaticTranscript':True,'speakerDiarization':False,'noSpeech':not rows,'segments':rows}
if start+span<duration:report['nextStartSeconds']=start+span
Path('/workspace/out/transcript.json').write_text(json.dumps(report,ensure_ascii=False))
Path('/workspace/out/transcript.srt').write_text(''.join(f'{i+1}\n{stamp(s["start"])} --> {stamp(s["end"])}\n{s["text"]}\n\n' for i,s in enumerate(rows)))
print(json.dumps({k:v for k,v in report.items() if k!='segments'},ensure_ascii=False))
