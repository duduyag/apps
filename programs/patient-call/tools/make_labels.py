# Renders all on-screen text/icons to 4-bit alpha bitmaps -> PatientCall/labels.h
from PIL import Image, ImageDraw, ImageFont
from bidi.algorithm import get_display
import os,re
H=os.path.dirname(os.path.abspath(__file__))
def font(s,w=600):
    f=ImageFont.truetype(H+'/Rubik.ttf',s,layout_engine=ImageFont.Layout.BASIC); f.set_variation_by_axes([w]); return f
def icon(d,k,cx,cy):
    S=4
    im=Image.new('L',(88*S,72*S),0); g=ImageDraw.Draw(im); w=8*S
    def line(p,w=w):
        p=[(x*S,y*S) for x,y in p]; g.line(p,fill=255,width=w,joint='curve')
        for x,y in p: g.ellipse((x-w/2,y-w/2,x+w/2,y+w/2),fill=255)
    if k=='check': line([(22,38),(38,54),(68,20)],10*S)
    if k=='person':
        g.ellipse((32*S,6*S,56*S,30*S),fill=255); g.pieslice((18*S,36*S,70*S,100*S),180,360,fill=255)
    if k=='walk':
        g.ellipse((12*S,10*S,32*S,30*S),fill=255); g.pieslice((2*S,35*S,42*S,87*S),180,360,fill=255)
        line([(52,36),(80,36)]); line([(69,25),(80,36),(69,47)])
    if k=='off':
        for r in (14,28,42): g.arc(((44-r)*S,(58-r)*S,(44+r)*S,(58+r)*S),225,315,fill=255,width=7*S)
        g.ellipse((39*S,53*S,49*S,63*S),fill=255)
        g.line((16*S,8*S,72*S,66*S),fill=0,width=20*S); line([(20,12),(68,62)],7*S)
    if k=='dots':
        for x in (22,44,66): g.ellipse(((x-7)*S,29*S,(x+7)*S,43*S),fill=255)
    im=im.resize((88,72),Image.LANCZOS); d.paste(im,(int(cx-44),int(cy-36)))
def label(ic,lines):
    im=Image.new('L',(360,360),0); d=ImageDraw.Draw(im)
    h=(84 if ic else 0)+sum(int(s*1.22) for _,s,_ in lines); y=180-h/2
    if ic: icon(im,ic,180,y+36); y+=84
    for t,s,w in lines:
        f=font(s,w); t=get_display(t); a=d.textlength(t,font=f)
        assert a<300,(t,a)
        d.text((180-a/2,y),t,font=f,fill=255); y+=int(s*1.22)
    return im
 # v1.1 split room screen / 5 minute notice are composed below
L={
 'OLDVER':((None,[('Different versions',28,600),('Update the other unit',21,400),('to the same version',21,400)]),(None,[('גרסאות שונות',32,600),('התקינו את אותה גרסה',21,400),('גם ביחידה השנייה',21,400)])),
 'SENDING':(('dots',[('Calling…',34,600)]),('dots',[('שולח…',34,600)])),
 'NOTIFIED':(('check',[('Front desk',32,600),('notified',32,600),('Tap to cancel',21,400)]),('check',[('הקבלה',32,600),('קיבלה הודעה',32,600),('געו לביטול',21,400)])),
 'COMING':(('walk',[('Patient',34,600),('on the way',34,600)]),('walk',[('המטופל',34,600),('בדרך',34,600)])),
 'IDLE_DESK':((None,[('Waiting',30,500)]),(None,[('ממתין',30,500)])),
 'CALL_DESK':(('person',[('Room is ready',35,700),('Send next patient',25,500),('Tap to confirm',21,400)]),('person',[('החדר מוכן',38,700),('נא להכניס מטופל',26,500),('געו לאישור',21,400)])),
 'SENT_DESK':(('check',[('Confirmed',34,600)]),('check',[('אושר',36,600)])),
 'NOLINK_ROOM':(('off',[('No connection',29,600),('Check other unit',21,400),('This unit: Operating room',20,600)]),('off',[('אין קשר',34,600),('בדקו את היחידה השנייה',21,400),('יחידה זו: חדר ניתוח',21,600)])),
 'SAME_ROOM':((None,[('Both units are set to',21,400),('Operating room',30,700),('Tap here to change',21,400),('this one to:',21,400),('Front desk',30,700)]),(None,[('שתי היחידות מוגדרות',21,400),('חדר ניתוח',32,700),('געו כאן כדי להפוך',21,400),('יחידה זו ל:',21,400),('קבלה',32,700)])),
 'NOLINK_DESK':(('off',[('No connection',29,600),('Check other unit',21,400),('This unit: Front desk',20,600)]),('off',[('אין קשר',34,600),('בדקו את היחידה השנייה',21,400),('יחידה זו: קבלה',21,600)])),
 'SAME_DESK':((None,[('Both units are set to',21,400),('Front desk',30,700),('Tap here to change',21,400),('this one to:',21,400),('Operating room',30,700)]),(None,[('שתי היחידות מוגדרות',21,400),('קבלה',32,700),('געו כאן כדי להפוך',21,400),('יחידה זו ל:',21,400),('חדר ניתוח',32,700)])),
}
B={}
for k,(e,h) in L.items(): B[k+'_EN']=label(*e); B[k+'_HE']=label(*h)
def two(a,b):
    im=Image.new('L',(360,360),0)
    for half,ls in ((92,a),(268,b)):
        d=ImageDraw.Draw(im); y=half-sum(int(s*1.25) for _,s in ls)/2
        for t,s in ls:
            f=font(s,600); t=get_display(t); d.text((180-d.textlength(t,font=f)/2,y),t,font=f,fill=255); y+=int(s*1.25)
    ImageDraw.Draw(im).rectangle((40,179,320,180),fill=130); return im
def at(y,lines,ic=None):
    im=Image.new('L',(360,360),0); d=ImageDraw.Draw(im)
    if ic: icon(im,ic,180,y+30); y+=68
    for t,sz,w in lines:
        f=font(sz,w); t=get_display(t); a=d.textlength(t,font=f); yy=y+sz*.6; half=(168**2-max(abs(yy-180)+sz*.5,0)**2)**.5
        assert a/2<half,(t,a/2,half)
        d.text((180-a/2,y),t,font=f,fill=255); y+=int(sz*1.22)
    return im
for lg,v in {'EN':dict(top=[('Ready for',29,600),('next patient',29,600)],five=[('Finishing in',22,500),('5 minutes',28,600)],
   snd='Sending…',ntf='Front desk notified',seen='Front desk confirmed',cancel='Tap here to cancel',fin='Finishing current patient',conf='Tap to confirm',ok='Confirmed',m=lambda n:f'{n} min',zero='Any moment'),
  'HE':dict(top=[('מוכן למטופל',30,600),('הבא',30,600)],five=[('מסיימים בעוד',23,500),('5 דקות',29,600)],
   snd='שולח…',ntf='הקבלה קיבלה הודעה',seen='הקבלה אישרה',cancel='געו כאן לביטול',fin='מסיימים עם המטופל',conf='געו לאישור',ok='אושר',m=lambda n:'דקה אחת' if n==1 else f'{n} דקות',zero='ממש עכשיו')}.items():
    B['TOP_'+lg]=at(46,v['top'],'person'); B['FIVE_'+lg]=at(236,v['five'])
    for k in ('snd','ntf','seen'): B['S'+k.upper()+'_'+lg]=at(263,[(v[k],20,500),(v['cancel'],17,400)])
    B['FIN_'+lg]=at(98,[(v['fin'],23,500)]); B['CONF_'+lg]=at(236,[(v['conf'],22,400)]); B['OK_'+lg]=at(230,[(v['ok'],22,500)],None)
    for n in range(6):
        t=v['m'](n) if n else v['zero']
        B[f'R{n}_{lg}']=at(221,[(t,31,700)]); B[f'D{n}_{lg}']=at(148,[(t,54 if n else 40,700)])
B['ROLE']=two([('Operating room',29),('חדר ניתוח',27)],[('Front desk',29),('קבלה',27)])
for n in '1234':
    B['PICK'+n]=label(None,[(n,110,700),('לחצו אם התמונה ברורה',23,500),('Tap if this is clear',23,500)])
B['ORIENT']=at(34,[('הצד הזה למעלה?',22,600),('לחצו כאן',22,600),('This side up? Tap',17,500)])
B['CHECK']=at(62,[('לחצו כאן לאישור',27,600),('Tap here to confirm',25,500)])
B['LANG']=two([('עברית',38)],[('English',38)])
o=open(H+'/../PatientCall/labels.h','w'); o.write('// generated by tools/make_labels.py\n#pragma once\n#include <stdint.h>\nstruct Label{int16_t x,y,w,h;const uint8_t*d;};\n'); ids=[]
B=dict(sorted(B.items(),key=lambda kv:(re.sub(r'_(EN|HE)$','',kv[0]) if not re.match(r'[RD]\d_',kv[0]) else kv[0][0]+'~'+kv[0][-2:]+kv[0][1],kv[0][-2:])))
for k,im in B.items():
    x0,y0,x1,y1=im.getbbox(); x1+=(x1-x0)&1; c=im.crop((x0,y0,x1,y1)); p=[(v+8)//17 for v in c.getdata()]
    b=[p[i]<<4|p[i+1] for i in range(0,len(p),2)]
    o.write(f'static const uint8_t D_{k}[]={{{",".join(map(str,b))}}};\n'); ids.append((k,x0,y0,x1-x0,y1-y0))
o.write('enum LabelId{'+','.join('L_'+i[0] for i in ids)+'};\nstatic const Label LABELS[]={'+','.join(f'{{{x},{y},{w},{h},D_{k}}}' for k,x,y,w,h in ids)+'};\n')
