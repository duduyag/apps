#include <cstdio>
#include <cstdlib>
#include <vector>
#include "../PatientCall/ui.h"
static uint16_t fb[360*360],ds[360*360];
static void shot(const char*n,const View&v){render(fb,ds,v);char f[80];sprintf(f,"out/%s.ppm",n);FILE*o=fopen(f,"wb");fprintf(o,"P6 360 360 255\n");
 for(int i=0;i<129600;i++){bool in=ds[i]<360;uint16_t c=in?fb[i]:0xffff;unsigned char p[3]={(unsigned char)((c>>11)*255/31),(unsigned char)((c>>5&63)*255/63),(unsigned char)((c&31)*255/31)};fwrite(p,1,3,o);}fclose(o);}
#define CHECK(c) if(!(c)){printf("FAIL line %d trial %d loss %d\n",__LINE__,trial,loss);return 1;}
int main(){buildDist(ds);int worst=0;
 for(int loss:{0,30,60})for(int trial=0;trial<2000;trial++){srand(trial+loss*10000);
  Logic a,b;uint32_t t=(trial%7==0)?0xFFFFF000u:rand()%5000;a.begin(ROLE_ROOM,rand(),t);b.begin(ROLE_DESK,rand(),t+3);
  auto run=[&](int ms,bool link=true){for(int i=0;i<ms;i++){t++;Packet p;if(a.tick(t,p)&&link&&rand()%100>=loss)b.rx(p,t);if(b.tick(t,p)&&link&&rand()%100>=loss)a.rx(p,t);}};
  CHECK(!a.tap(t)); run(4000+rand()%500);if(!a.linked(t)||!b.linked(t))run(4000);
  if(!a.linked(t))continue;
  CHECK(a.state==ST_IDLE&&b.state==ST_IDLE);
  CHECK(a.tap(t)&&a.state==ST_READY);run(5);CHECK(!a.tap(t)); // double tap ignored
  int n=0;while(!(b.state==ST_READY&&a.delivered())&&n<20000){run(1);n++;}CHECK(n<5000);if(n>worst)worst=n;
  run(500);CHECK(b.tap(t)||!b.linked(t));n=0;while(a.state!=ST_COMING&&n<20000){run(1);n++;if(!b.ackPending&&b.state==ST_READY)b.tap(t);}CHECK(n<5000);
  run(3000);CHECK(b.state==ST_COMING);run(61000);CHECK(a.state==ST_IDLE);run(4000);CHECK(b.state==ST_IDLE);
  if(!a.linked(t))continue; CHECK(a.tap(t));run(3000);a.tap(t);CHECK(a.state==ST_IDLE);run(4000);CHECK(b.state==ST_IDLE); // cancel
  run(6000,false);CHECK(!a.linked(t)&&!b.linked(t)&&!a.tap(t));}
 // same role on both -> detected on both; switching one links them; a second room next to a linked desk is no conflict
 for(Role ro:{ROLE_ROOM,ROLE_DESK})for(int k=0;k<500;k++){int trial=k,loss=30;srand(k);Logic u[3];uint32_t t=k*7;u[0].begin(ro,rand(),t);u[1].begin(ro,rand(),t+9);int n=2;
  auto go=[&](int ms){for(int i=0;i<ms;i++){t++;Packet p;for(int a=0;a<n;a++)if(u[a].tick(t,p))for(int b=0;b<n;b++)if(a!=b&&rand()%100>=loss)u[b].rx(p,t);}};
  go(4000);CHECK(u[0].sameRole(t)&&u[1].sameRole(t)&&!u[0].linked(t));
  u[1]=Logic();u[1].begin(ro==ROLE_ROOM?ROLE_DESK:ROLE_ROOM,rand(),t);go(7000);CHECK(u[0].linked(t)&&u[1].linked(t)&&!u[0].sameRole(t)&&!u[1].sameRole(t));
  if(ro==ROLE_ROOM){n=3;u[2].begin(ROLE_ROOM,rand(),t);go(4000);CHECK(!u[0].sameRole(t)&&!u[2].sameRole(t));}}
 puts("same-role ok");
 // 5-minute notice: delivered, confirmed, countdown agrees, then ready / cancel / timeout; plus random tapping
 for(int k=0;k<600;k++){int trial=k,loss=k%3*25;srand(k);Logic a,b;uint32_t t=k%5?k*11:0xFFFF0000u;a.begin(ROLE_ROOM,rand(),t);b.begin(ROLE_DESK,rand(),t+7);
  auto go=[&](int ms){for(int i=0;i<ms;i++){t++;Packet p;if(a.tick(t,p)&&rand()%100>=loss)b.rx(p,t);if(b.tick(t,p)&&rand()%100>=loss)a.rx(p,t);}};
  go(4000);if(!a.linked(t))continue;CHECK(a.tap(t,true)&&a.state==ST_SOON);go(2500);CHECK(b.state==ST_SOON&&a.delivered()&&b.minutes(t)==5);
  CHECK(b.tap(t)||!b.linked(t));go(2500);if(a.state!=ST_SOON_OK)continue;CHECK(b.state==ST_SOON_OK&&a.left(t)>280);
  go(120000);CHECK(a.minutes(t)==3&&abs(a.left(t)-b.left(t))<=5&&a.state==ST_SOON_OK);
  if(k%3==0){CHECK(a.tap(t,false)&&a.state==ST_READY);go(2500);CHECK(b.state==ST_READY);b.tap(t);go(2500);CHECK(a.state==ST_COMING||loss);}
  else if(k%3==1){CHECK(a.tap(t,true)&&a.state==ST_IDLE);go(3000);CHECK(b.state==ST_IDLE);}
  else{go(200000);CHECK(a.minutes(t)==0&&a.state==ST_SOON_OK);if(k<30){go(900000);CHECK(a.state==ST_IDLE&&(b.state==ST_IDLE||!b.linked(t)));}}
  for(int i=0;i<40;i++){if(rand()&1)a.tap(t,rand()&1);else b.tap(t);go(rand()%2500);}go(8000);if(a.linked(t)&&b.linked(t))CHECK(a.state==b.state&&a.seq==b.seq);
  Packet o={MAGIC,0,ROLE_ROOM,ST_READY,0,1,0};Logic c;c.begin(ROLE_DESK,1,t);c.rx(o,t);CHECK(c.oldPeer(t)&&c.state==ST_IDLE&&!c.linked(t));}
 puts("5-minute ok");
 printf("sim ok, worst delivery %d ms\n",worst);
 Logic r,d;r.role=ROLE_ROOM;d.role=ROLE_DESK;uint32_t n=1200;r.everRx=d.everRx=true;r.lastRx=d.lastRx=n;
 for(int h=0;h<2;h++){char s[40];auto S=[&](const char*k,Logic&l){sprintf(s,"%d_%s",h,k);shot(s,viewFor(l,n,h));};
 r.soonAt=n-70000;d.peerLeft=300;r.state=ST_SOON;r.peerSeq=9;S("a_room_soon_sending",r);r.peerSeq=0;S("b_room_soon_notified",r);r.state=ST_SOON_OK;S("c_room_soon_seen",r);d.changed=n;d.state=ST_SOON;S("d_desk_soon",d);d.state=ST_SOON_OK;d.peerLeft=170;S("e_desk_soon_ok",d);d.peerLeft=0;S("f_desk_zero",d);d.everOld=true;d.lastOld=n;d.lastRx=n-9999;S("g_old",d);d.everOld=false;d.lastRx=n;
 r.state=ST_IDLE;S("1room_idle",r);r.state=ST_READY;r.peerSeq=9;S("2room_sending",r);r.peerSeq=0;S("3room_notified",r);r.state=ST_COMING;S("4room_coming",r);
 d.changed=n;d.state=ST_IDLE;S("5desk_idle",d);d.state=ST_READY;S("6desk_call",d);d.state=ST_COMING;S("7desk_sent",d);d.lastRx=n-9999;S("8nolink",d);r.lastRx=n-9999;S("8nolinkR",r);r.everSame=d.everSame=true;r.lastSame=d.lastSame=n;S("9sameR",r);S("9sameD",d);r.everSame=d.everSame=false;r.lastRx=n;d.lastRx=n;}
 shot("3_pick",viewPick(0));shot("2_role",viewSetup(2));shot("2_lang",viewSetup(3));
 auto save=[&](const char*n){char f[80];sprintf(f,"out/%s.ppm",n);FILE*o=fopen(f,"wb");fprintf(o,"P6 360 360 255\n");for(int i=0;i<129600;i++){uint16_t q=ds[i]<360?fb[i]:0xffff;unsigned char p[3]={(unsigned char)((q>>11)*255/31),(unsigned char)((q>>5&63)*255/63),(unsigned char)((q&31)*255/31)};fwrite(p,1,3,o);}fclose(o);};
 render(fb,ds,viewSetup(0),0,true);save("3_sides");render(fb,ds,viewSetup(1),1);save("3_check");
 // turning: every panel pixel equals the unturned picture at its rotated place, and rowOf agrees with it
 static uint16_t c[129600];r.state=ST_IDLE;View v=viewFor(r,n,true);render(c,ds,v,0);
 for(int k=0;k<4;k++){render(fb,ds,v,k);char nm[20];sprintf(nm,"3_turn%d",k);save(nm);
  for(int y=0;y<360;y++)for(int x=0;x<360;x++){int px=k==0?x:k==1?359-y:k==2?359-x:y,py=k==0?y:k==1?x:k==2?359-y:359-x;
   if(fb[py*360+px]!=c[y*360+x]||rowOf(k,px,py)!=y){printf("TURN BAD %d\n",k);return 1;}}
  int px=k==0||k==2?180:k==1?300:60,py=k==0?60:k==2?300:180;if(sideOf(px,py)!=k){puts("SIDE BAD");return 1;}}
 // swapped touch: user wants k, chip mirrors x -> check page must end in the wanted direction
 for(int m=0;m<2;m++)for(int k=1;k<4;k+=2){int px=k==1?300:60;int raw=m?359-px:px;int turn=sideOf(raw,180);bool mir=false;
  int cx=turn==1?270:90;/*where the check text really is*/int rx=m?359-cx:cx;if(rowOf(turn,rx,180)>180){mir=!mir;turn^=2;}
  if(turn!=k||mir!=(m==1)){puts("MIRROR BAD");return 1;}}
 puts("turn ok");}
