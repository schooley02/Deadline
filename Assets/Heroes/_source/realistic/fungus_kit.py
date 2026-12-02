# Shared zombie fungus kit: pod shapes + colours taken from the Health zombie nurse.
R=(0x34,0x54,0x34,255); B=(0x98,0xcc,0x84,255); H=(0xce,0xee,0xba,255); M=(0x60,0x92,0x5a,255)
PODS={
 'big':   [".RRR.","RBBBR","RBHHR","RBBMR",".RRR."],
 'mid':   [".RR.","RBHR","RBBR",".RR."],
 'small': ["RBR","BHM","RMR"],
 'tiny':  ["BH","MB"],
}
def stamp(px,kind,x,y):
    for j,row in enumerate(PODS[kind]):
        for i,ch in enumerate(row):
            if ch!='.': px[x+i,y+j]={'R':R,'B':B,'H':H,'M':M}[ch]
