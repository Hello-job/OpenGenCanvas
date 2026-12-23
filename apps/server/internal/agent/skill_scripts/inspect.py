import json, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw

opts=json.loads(sys.argv[1]); source='/workspace/inputs/media'
probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_format','-show_streams','-of','json',source],timeout=15))
streams=probe.get('streams',[])
duration=float(probe.get('format',{}).get('duration',0))
report={'durationSeconds':duration,'streams':[{k:s[k] for k in ['codec_type','codec_name','width','height','sample_rate','channels','r_frame_rate'] if k in s} for s in streams], 'audioTranscribed':False}
if opts['kind']=='image':
    with Image.open(source) as image:
        image.thumbnail((1024,1024)); image.convert('RGB').save('/workspace/out/preview.jpg',quality=85)
    report['preview']='preview.jpg'
elif opts['kind']=='video':
    if not any(s.get('codec_type')=='video' for s in streams): raise ValueError('media_has_no_video')
    start=opts.get('startSeconds',0)
    if start>=duration: raise ValueError('start_outside_media')
    span=min(opts.get('durationSeconds') or 30,duration-start)
    count=opts.get('frames') or 4
    times=[start+span*(i+0.5)/count for i in range(count)]
    sheet=Image.new('RGB',(512*min(2,count),312*((count+1)//2)),(28,28,28))
    draw=ImageDraw.Draw(sheet)
    for i,seconds in enumerate(times):
        target=f'/workspace/tmp/frame-{i}.jpg'
        subprocess.run(['ffmpeg','-v','error','-ss',str(seconds),'-i',source,'-frames:v','1','-vf',
                        'scale=512:288:force_original_aspect_ratio=decrease','-threads','2',target],check=True,timeout=20)
        with Image.open(target) as frame: sheet.paste(frame,((i%2)*512,(i//2)*312))
        draw.text(((i%2)*512+5,(i//2)*312+291),f'{seconds:.3f}s',fill='white')
    sheet.save('/workspace/out/contact-sheet.jpg',quality=85)
    report.update(preview='contact-sheet.jpg',sampleTimes=times,startSeconds=start,endSeconds=start+span,
                  complete=start+span>=duration, samplingOnly=True)
    if start+span<duration:report['nextStartSeconds']=start+span
Path('/workspace/out/media-report.json').write_text(json.dumps(report,ensure_ascii=False))
print(json.dumps(report,ensure_ascii=False))
