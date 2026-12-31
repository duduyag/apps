// Renderer: radial colour table + alpha labels into a 360x360 RGB565 buffer.
#pragma once
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include "labels.h"
#include "logic.h"
struct Rgb{float r,g,b;};
static inline Rgb mix(Rgb a,Rgb b,float t){return{a.r+(b.r-a.r)*t,a.g+(b.g-a.g)*t,a.b+(b.b-a.b)*t};}
static inline uint16_t to565(Rgb c){return((uint16_t)(c.r+.5f)>>3)<<11|((uint16_t)(c.g+.5f)>>2)<<5|((uint16_t)(c.b+.5f)>>3);}
static const int SPLIT=212; // touch and picture boundary of the split room screen
struct View{int label;Rgb bg,ring,text;float glow;float bright;int extra[2]={-1,-1};bool split=false;Rgb low={0,0,0};}; // split: lower part has its own colour // glow 0..1 ring strength, bright = backlight 0..1
static void buildDist(uint16_t*d){for(int y=0;y<360;y++)for(int x=0;x<360;x++){float dx=x-179.5f,dy=y-179.5f;float r=sqrtf(dx*dx+dy*dy)*2;d[y*360+x]=r>399?399:(uint16_t)r;}}
static View viewSetup(int page){return{page==0?(int)L_ORIENT:page==1?(int)L_CHECK:page==2?(int)L_ROLE:(int)L_LANG,{16,24,34},{60,110,160},{255,255,255},.5f,.8f};}
static View viewPick(int i){View v=viewSetup(0);v.label=L_PICK1+i;return v;}
static View viewFor(const Logic&l,uint32_t now,bool he){
  float t=now/1000.0f,p=.5f-.5f*cosf(t*2*3.14159265f/2.4f);
  const Rgb W{255,255,255},dark{12,16,22};
  int k;View v;
  const Rgb amber{250,180,40};const int h=he?1:0;
  if(l.oldPeer(now)){v={0,{70,44,8},{250,170,40},W,.7f,.75f};k=L_OLDVER_EN;}
  else if(l.sameRole(now)){v={0,{70,44,8},{250,170,40},W,.7f,.75f};k=l.role==ROLE_ROOM?L_SAME_ROOM_EN:L_SAME_DESK_EN;}
  else if(!l.linked(now)){v={0,dark,{190,80,40},{235,190,170},.6f,.6f};k=l.role==ROLE_ROOM?L_NOLINK_ROOM_EN:L_NOLINK_DESK_EN;}
  else if(l.role==ROLE_ROOM){
    if(l.state==ST_IDLE){v={0,{14,44,66},{60,150,205},W,.6f,.6f};k=L_TOP_EN;v.split=true;v.low={74,50,10};v.extra[0]=L_FIVE_EN+h;}
    else if(l.soon()){v={0,{14,44,66},amber,W,.7f,.65f};k=L_TOP_EN;v.split=true;
      v.low=l.state==ST_SOON_OK?Rgb{12,74,46}:Rgb{96,64,8};
      v.extra[0]=(he?L_R0_HE:L_R0_EN)+l.minutes(now);
      v.extra[1]=(l.state==ST_SOON_OK?L_SSEEN_EN:l.delivered()?L_SNTF_EN:L_SSND_EN)+h;}
    else if(l.state==ST_READY&&!l.delivered()){v={0,{70,50,8},{250,180,40},W,p,.8f};k=L_SENDING_EN;}
    else if(l.state==ST_READY){v={0,{8,74,44},{60,220,130},W,.7f,.7f};k=L_NOTIFIED_EN;}
    else{v={0,{12,58,120},{90,170,255},W,.4f+.6f*p,.8f};k=L_COMING_EN;}
  }else{
    if(l.state==ST_IDLE){v={0,{10,16,22},{50,85,110},{170,190,205},.6f,.45f};k=L_IDLE_DESK_EN;}
    else if(l.soon()){bool ok=l.state==ST_SOON_OK||l.ackPending;
      if(ok)v={0,{44,30,8},{170,120,35},{255,226,170},.6f,.5f};else v={0,mix({70,46,4},{140,94,14},p),{255,200,80},W,.3f+.7f*p,.45f+.55f*p};
      k=L_FIN_EN;v.extra[0]=(he?L_D0_HE:L_D0_EN)+l.minutes(now);v.extra[1]=(ok?L_OK_EN:L_CONF_EN)+h;}
    else if(l.state==ST_READY&&!l.ackPending){v={0,mix({4,70,38},{10,130,72},p),{120,255,175},W,.3f+.7f*p,.45f+.55f*p};k=L_CALL_DESK_EN;}
    else{v={0,{12,58,120},{90,170,255},W,.5f,.5f};k=L_SENT_DESK_EN;
      if(l.state==ST_COMING&&now-l.changed>6000){v={0,{10,16,22},{50,85,110},{170,190,205},.6f,.45f};k=L_IDLE_DESK_EN;}}
  }
  v.label=k+h;return v;
}
// Orientation k = quarter turns clockwise. Which picture row does a panel point belong to?
static inline int rowOf(int k,int px,int py){return k==0?py:k==1?359-px:k==2?359-py:px;}
// Orientation page: the panel side that was tapped becomes the top of the picture.
static inline int sideOf(int px,int py){int dx=px-180,dy=py-180;return abs(dy)>=abs(dx)?(dy<0?0:2):(dx>0?1:3);}
static void drawLabel(uint16_t*fb,int id,Rgb text,int k){
  if(id<0)return;const Label&L=LABELS[id];uint16_t tx=to565(text);int tr=tx>>11,tg=tx>>5&63,tb=tx&31;
  static const int O[4]={0,359,360*360-1,359*360},SX[4]={1,360,-1,-360},SY[4]={360,-1,-360,1};
  for(int y=0;y<L.h;y++){const uint8_t*s=L.d+y*(L.w/2);int o=O[k]+SY[k]*(L.y+y)+SX[k]*L.x;
    for(int x=0;x<L.w;x++,o+=SX[k]){int a=x&1?s[x>>1]&15:s[x>>1]>>4;if(!a)continue;uint16_t c=fb[o];int r=c>>11,g=c>>5&63,b=c&31;
      fb[o]=(r+(tr-r)*a/15)<<11|(g+(tg-g)*a/15)<<5|(b+(tb-b)*a/15);}}
}
static void render(uint16_t*fb,const uint16_t*dist,const View&v,int k=0,bool fourSides=false){
  static uint16_t lut[2][400];
  for(int n=0;n<(v.split?2:1);n++){Rgb bg=n?v.low:v.bg;
    for(int i=0;i<400;i++){float r=i*.5f,a=1-fabsf(r-168)/4.5f;a=a<0?0:a>1?1:a;
      float g=1-(178-r)/70;g=g<0?0:g>1?1:g;lut[n][i]=to565(mix(mix(bg,v.ring,g*g*.35f*v.glow),v.ring,a*(.25f+.75f*v.glow)));}}
  for(int y=0;y<360;y++)for(int x=0;x<360;x++){int i=y*360+x;fb[i]=lut[v.split&&rowOf(k,x,y)>=SPLIT][dist[i]];}
  if(fourSides){uint16_t c=to565({90,110,130});for(int i=60;i<300;i++){fb[i*360+i]=c;fb[i*360+359-i]=c;}
    for(int n=0;n<4;n++)drawLabel(fb,v.label,v.text,n);return;}
  for(int id:{v.label,v.extra[0],v.extra[1]})drawLabel(fb,id,v.text,k);
}
