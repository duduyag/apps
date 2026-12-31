// Patient call: operating room unit <-> front desk unit, over ESP-NOW (no Wi-Fi network needed).
// Same firmware on both units; the role is chosen on the screen at first start.
// Hold the screen 8 s = choose orientation, role and language again.  Press BOOT = pick the display setup again.
#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <Preferences.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <Arduino_GFX_Library.h>
#include "ui.h"
#include "panel_v2.h"
#define VERSION "1.3.0"
#define CHANNEL 1
// Guition JC3636W518
enum{P_SCK=9,P_CS=10,P_D0=11,P_D1=12,P_D2=13,P_D3=14,P_RST=47,P_BL=15,P_SDA=7,P_SCL=8,P_TRST=40,P_BOOT=0,TP=0x15};

static Logic L;static Preferences prefs;static Arduino_GFX*gfx;
static uint16_t*fb,*dist;static bool he;static int page;static Role newRole;static uint8_t panel;static bool picking;static uint32_t pickAt;static Arduino_DataBus*bus;
static uint8_t turn; // quarter turns clockwise of picture and touch (2 = USB at the bottom)
static bool mirrorX; // touch chip reports left/right swapped; found out on the check page
static bool boardOk;static volatile uint32_t rxAll;static uint32_t txOk,txErr;static int radioErr;static QueueHandle_t rxq;
static const uint8_t BCAST[6]={255,255,255,255,255,255};

static void onRx(const esp_now_recv_info_t*,const uint8_t*d,int n){
  rxAll++;Packet p={};if(n<12||n>(int)sizeof(Packet)+32)return;memcpy(&p,d,n<(int)sizeof p?n:sizeof p);
  if(n!=sizeof p||p.ver!=PROTO)p.ver=0; // other version: only noted, never acted on
  xQueueSend(rxq,&p,0);}

static bool touchInit(){
  pinMode(P_TRST,OUTPUT);digitalWrite(P_TRST,LOW);delay(10);digitalWrite(P_TRST,HIGH);delay(60);
  Wire.begin(P_SDA,P_SCL,400000);
  for(int i=0;i<20;i++){Wire.beginTransmission(TP);
    if(Wire.endTransmission()==0){Wire.beginTransmission(TP);Wire.write(0xFE);Wire.write(0xFF);Wire.endTransmission();return true;}
    delay(10);}
  return false;
}
static bool touchRead(int&x,int&y){
  Wire.beginTransmission(TP);Wire.write(0x02);if(Wire.endTransmission(false))return false;
  if(Wire.requestFrom(TP,5)!=5)return false;
  uint8_t b[5];for(auto&v:b)v=Wire.read();
  x=constrain((b[1]&15)<<8|b[2],0,359);y=constrain((b[3]&15)<<8|b[4],0,359);return (b[0]&15)==1;
}
static const int PANELS=4;
static bool panelStart(uint8_t i,bool first){
  const uint8_t*ini[PANELS]={panel_v2_init,st77916_180_init_operations,st77916_150_init_operations,st77916_hd18004c18_init_operations};
  const size_t len[PANELS]={sizeof(panel_v2_init),sizeof(st77916_180_init_operations),sizeof(st77916_150_init_operations),sizeof(st77916_hd18004c18_init_operations)};
  alignas(8) static uint8_t mem[sizeof(Arduino_ST77916)]; // one slot reused, so cycling never leaks memory
  gfx=new(mem) Arduino_ST77916(bus,P_RST,0,true,360,360,0,0,0,0,ini[i],len[i]);
  bool ok=gfx->begin(first?20000000:GFX_SKIP_DATABUS_BEGIN);gfx->fillScreen(0);return ok;
}
static void restartSetup(){prefs.putUChar("role",0);delay(50);ESP.restart();}
static bool sidesPage(){return !L.role&&!picking&&page==0;} // shows the same text on all four sides
static void tapped(int px,int py,uint32_t now){
  Serial.printf("TOUCH x=%d y=%d turn=%d mirror=%d\n",px,py,turn,mirrorX);
  if(mirrorX)px=359-px;
  int y=rowOf(turn,px,py);
  if(picking){if(now-pickAt<700)return;prefs.putUChar("panel3",panel);Serial.printf("PANEL chosen=%d\n",panel);delay(50);ESP.restart();}
  if(L.role&&L.sameRole(now)){if(now<3000)return;prefs.putUChar("turn",turn);prefs.putUChar("role",L.role==ROLE_ROOM?ROLE_DESK:ROLE_ROOM);delay(50);ESP.restart();}
  if(L.role!=ROLE_NONE){bool r=L.tap(now,y>=SPLIT);Serial.printf("TAP accepted=%d state=%d\n",r,L.state);return;}
  if(page==0){turn=sideOf(px,py);page=turn&1?1:2;}
  else if(page==1){ // the text is in the upper half: a tap in the lower half means left/right are swapped
    if(abs(y-180)<35)return;
    if(y>180){mirrorX=!mirrorX;turn^=2;prefs.putBool("mirx",mirrorX);}
    page=2;}
  else if(page==2){newRole=y<180?ROLE_ROOM:ROLE_DESK;page=3;}
  else{prefs.putUChar("turn",turn);prefs.putBool("he",y<180);prefs.putUChar("role",newRole);delay(50);ESP.restart();}
}
void setup(){
  Serial.begin(115200);delay(300);
  pinMode(P_BOOT,INPUT_PULLUP);
  boardOk=touchInit();
  if(!boardOk){Serial.println("BOARD unknown: touch chip not found on JC3636W518 pins; screen left off");Wire.end();return;}
  prefs.begin("pcall");he=prefs.getBool("he",true);panel=prefs.getUChar("panel3",0);if(panel>=PANELS)panel=0;picking=prefs.getBool("pick",false);if(picking){panel=0;prefs.remove("pick");}
  Role role=(Role)prefs.getUChar("role",0);if(role>ROLE_DESK)role=ROLE_NONE;
  // 1.2.0 stored only 0/180 degrees as "rot"; the front desk default is USB at the bottom
  turn=prefs.getUChar("turn",prefs.getBool("rot",role==ROLE_DESK)?2:0)&3;mirrorX=prefs.getBool("mirx",false);
  fb=(uint16_t*)ps_malloc(360*360*2);dist=(uint16_t*)ps_malloc(360*360*2);
  if(!fb||!dist){Serial.println("ERROR no PSRAM");boardOk=false;return;}
  buildDist(dist);ledcAttach(P_BL,5000,10);ledcWrite(P_BL,0);
  rxq=xQueueCreate(16,sizeof(Packet));
  L.begin(role,esp_random(),millis());
  WiFi.mode(WIFI_STA);esp_wifi_set_ps(WIFI_PS_NONE);esp_err_t ce=esp_wifi_set_channel(CHANNEL,WIFI_SECOND_CHAN_NONE);
  esp_err_t e=esp_now_init();esp_now_register_recv_cb(onRx);
  esp_now_peer_info_t pi={};memcpy(pi.peer_addr,BCAST,6);pi.channel=CHANNEL;pi.ifidx=WIFI_IF_STA;esp_err_t pe=esp_now_add_peer(&pi);radioErr=ce?ce:e?e:pe;
  delay(150);
  bus=new Arduino_ESP32QSPI(P_CS,P_SCK,P_D0,P_D1,P_D2,P_D3);
  bool ok=panelStart(panel,true);pickAt=millis();
  if(!picking)panelStart(panel,false); // same path as the picker: reset and set up once more
  Serial.printf("PatientCall " VERSION " board=JC3636W518 display=%d panel=%d radio=%d role=%d\n",ok,panel,e==ESP_OK,role);
}
void loop(){
  if(!boardOk){static uint32_t s;if(millis()-s>3000){s=millis();Serial.println("BOARD unknown");}delay(50);return;}
  uint32_t now=millis();Packet p;
  while(xQueueReceive(rxq,&p,0)==pdTRUE)if(L.role)L.rx(p,now);
  static uint32_t tRead,down,lastSeen;static bool held;static int tx,ty;
  if(now-tRead>=15){tRead=now;int x,y;
    if(touchRead(x,y)){lastSeen=now;if(!held){held=true;down=now;tx=x;ty=y;}}
    else if(held&&now-lastSeen>60){held=false;if(lastSeen-down<2500)tapped(tx,ty,now);}}
  if(held&&!picking&&L.role&&now-down>8000)restartSetup();
  static bool b0=true;bool b=digitalRead(P_BOOT);
  if(!b&&b0&&now>2000){delay(30);prefs.putBool("pick",true);while(!digitalRead(P_BOOT))delay(10);ESP.restart();}
  b0=b;
  if(picking&&!held&&now-pickAt>6000){panel=(panel+1)%PANELS;ledcWrite(P_BL,0);panelStart(panel,false);pickAt=now=millis();}
  if(L.role&&L.tick(now,p)){if(esp_now_send(BCAST,(uint8_t*)&p,sizeof p)==ESP_OK)txOk++;else txErr++;}
  static uint32_t tDraw;
  if(now-tDraw>=50){tDraw=now;View v=picking?viewPick(panel):L.role?viewFor(L,now,he):viewSetup(page);
    render(fb,dist,v,turn,sidesPage());gfx->draw16bitRGBBitmap(0,0,fb,360,360);ledcWrite(P_BL,(uint32_t)(v.bright*v.bright*1023));}
  static uint32_t tLog;if(now-tLog>5000){tLog=now;Serial.printf("OK " VERSION " role=%d state=%d linked=%d panel=%d picking=%d turn=%d same=%d radio=%d ch=%d tx=%lu txerr=%lu rx=%lu\n",L.role,L.state,L.linked(now),panel,picking,turn,L.sameRole(now),radioErr,(int)WiFi.channel(),(unsigned long)txOk,(unsigned long)txErr,(unsigned long)rxAll);}
  delay(2);
}
