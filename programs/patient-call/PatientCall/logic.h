// Link protocol. Pure C++ so it can be simulated on a PC (test/).
// The room unit owns the state; the desk mirrors it and echoes back what it shows.
#pragma once
#include <stdint.h>
enum Role:uint8_t{ROLE_NONE=0,ROLE_ROOM=1,ROLE_DESK=2};
enum State:uint8_t{ST_IDLE=0,ST_READY=1,ST_COMING=2,ST_SOON=3,ST_SOON_OK=4}; // SOON = finishing in 5 min, SOON_OK = desk confirmed
struct __attribute__((packed)) Packet{uint32_t magic;uint8_t ver,role,state,ack;uint32_t seq;uint16_t left;}; // left = seconds of the 5 minutes
static const uint8_t PROTO=2;
static const uint32_t MAGIC=0x44504331; // "DPC1"
static const uint32_t LINK_TIMEOUT=5000,BEAT=500,FAST_BEAT=60,FAST_FOR=1200,COMING_FOR=60000,TAP_LOCK=1200,SOON_FOR=300000,SOON_MAX=1200000;
struct Logic{
  Role role=ROLE_NONE;State state=ST_IDLE;uint32_t seq=0;
  uint32_t peerSeq=0;bool peerAck=false;uint32_t lastRx=0;bool everRx=false;
  uint32_t lastTx=0,changed=0,lastTap=0;bool ackPending=false;uint32_t ackSeq=0;
  uint32_t soonAt=0;uint16_t peerLeft=0;
  bool soon()const{return state==ST_SOON||state==ST_SOON_OK;}
  uint16_t left(uint32_t now)const{if(role==ROLE_DESK)return peerLeft;if(!soon())return 0;uint32_t e=now-soonAt;return e>=SOON_FOR?0:(SOON_FOR-e+999)/1000;}
  int minutes(uint32_t now)const{return(left(now)+59)/60;}
  uint32_t lastOld=0;bool everOld=false; // partner runs an incompatible version
  bool oldPeer(uint32_t now)const{return !linked(now)&&everOld&&now-lastOld<LINK_TIMEOUT;}
  uint32_t lastSame=0;bool everSame=false;
  // another unit with OUR role is talking and no partner is: the roles were set the same
  bool sameRole(uint32_t now)const{return !linked(now)&&everSame&&now-lastSame<LINK_TIMEOUT;}
  void begin(Role r,uint32_t seed,uint32_t now){role=r;seq=seed;changed=lastTx=now;lastTap=now-TAP_LOCK;}
  bool linked(uint32_t now)const{return everRx&&now-lastRx<LINK_TIMEOUT;}
  bool delivered()const{return peerSeq==seq;}
  void set(State s,uint32_t now){state=s;seq++;changed=now;}
  bool tap(uint32_t now,bool bottom=false){
    if(now-lastTap<TAP_LOCK)return false;
    if(role==ROLE_ROOM){
      lastTap=now;
      if(state==ST_IDLE){if(!linked(now)){lastTap=now-TAP_LOCK;return false;}if(bottom){soonAt=now;set(ST_SOON,now);}else set(ST_READY,now);}
      else if(soon()&&!bottom)set(ST_READY,now);
      else set(ST_IDLE,now);
      return true;
    }
    if(role==ROLE_DESK&&(state==ST_READY||state==ST_SOON)&&!ackPending&&linked(now)&&now-changed>400){
      lastTap=now;ackPending=true;ackSeq=seq;changed=now;return true;}
    return false;
  }
  void rx(const Packet&p,uint32_t now){
    if(p.magic==MAGIC&&p.ver!=PROTO){lastOld=now;everOld=true;return;}
    if(p.magic!=MAGIC||p.ver!=PROTO||p.role<1||p.role>2)return;
    if(p.role==role){lastSame=now;everSame=true;return;}
    lastRx=now;everRx=true;
    if(role==ROLE_ROOM){
      peerSeq=p.seq;
      if(p.ack&&p.seq==seq){if(state==ST_READY)set(ST_COMING,now);else if(state==ST_SOON)set(ST_SOON_OK,now);}
    }else{
      if(p.state>ST_SOON_OK)return;
      peerLeft=p.left;
      if(p.seq!=seq||p.state!=state){seq=p.seq;state=(State)p.state;ackPending=false;changed=now;}
    }
  }
  // true when a packet should be transmitted now
  bool tick(uint32_t now,Packet&o){
    if(role==ROLE_ROOM&&state==ST_COMING&&now-changed>COMING_FOR)set(ST_IDLE,now);
    if(role==ROLE_ROOM&&soon()&&now-soonAt>SOON_MAX)set(ST_IDLE,now);
    uint32_t every=(now-changed<FAST_FOR||ackPending)?FAST_BEAT:BEAT;
    if(now-lastTx<every)return false;
    lastTx=now;o={MAGIC,PROTO,role,state,(uint8_t)(ackPending&&ackSeq==seq),seq,left(now)};return true;
  }
};
