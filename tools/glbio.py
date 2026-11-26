import json,struct
import numpy as np
CT={5126:np.float32,5123:np.uint16,5121:np.uint8,5125:np.uint32}
NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
class GLB:
    def __init__(s,path):
        f=open(path,'rb').read()
        jl=struct.unpack('<I',f[12:16])[0]; s.j=json.loads(f[20:20+jl])
        bl=struct.unpack('<I',f[20+jl:24+jl])[0]
        s.bin=bytearray(f[28+jl:28+jl+bl])
    def view(s,i):
        a=s.j['accessors'][i]; bv=s.j['bufferViews'][a['bufferView']]
        ct=CT[a['componentType']]; n=NC[a['type']]; isz=np.dtype(ct).itemsize
        off=bv.get('byteOffset',0)+a.get('byteOffset',0); stride=bv.get('byteStride') or n*isz
        return a,ct,n,off,stride
    def read(s,i):
        a,ct,n,off,stride=s.view(i)
        raw=np.frombuffer(bytes(s.bin[off:off+stride*a['count']]),dtype=np.uint8).reshape(a['count'],stride)
        arr=raw[:,:n*np.dtype(ct).itemsize].copy().view(ct).reshape(a['count'],n)
        if a.get('normalized'): return arr.astype(np.float64)/np.iinfo(ct).max
        return arr.astype(np.float64)
    def write(s,i,vals):
        a,ct,n,off,stride=s.view(i)
        if a.get('normalized'):
            m=np.iinfo(ct).max; v=np.round(np.asarray(vals)*m)
            # keep sums exact after quantisation
            if n==4: 
                diff=m-v.sum(1); idx=v.argmax(1); v[np.arange(len(v)),idx]+=diff
            v=v.astype(ct)
        else: v=np.asarray(vals).astype(ct)
        isz=np.dtype(ct).itemsize
        for k in range(a['count']):
            pass
        raw=np.frombuffer(bytes(s.bin[off:off+stride*a['count']]),dtype=np.uint8).reshape(a['count'],stride).copy()
        raw[:,:n*isz]=v.reshape(a['count'],n).view(np.uint8).reshape(a['count'],n*isz)
        s.bin[off:off+stride*a['count']]=raw.tobytes()
    def save(s,path):
        js=json.dumps(s.j,separators=(',',':')).encode()
        js+=b' '*((4-len(js)%4)%4)
        b=bytes(s.bin); b+=b'\0'*((4-len(b)%4)%4)
        total=12+8+len(js)+8+len(b)
        out=struct.pack('<III',0x46546C67,2,total)+struct.pack('<I',len(js))+b'JSON'+js+struct.pack('<I',len(b))+b'BIN\0'+b
        open(path,'wb').write(out)
