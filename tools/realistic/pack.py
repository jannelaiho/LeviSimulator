import gzip,json,struct
import numpy as np
A='/tmp/a/ara/package/assets/'
def load(f):
    b=gzip.decompress(open(A+f,'rb').read()); n=struct.unpack('<I',b[4:8])[0]
    h=json.loads(b[8:8+n].rstrip(b'\0 ')); o=8+n
    T=dict(Uint32Array='<u4',Float32Array='<f4',Uint8Array='u1',Uint16Array='<u2',Int16Array='<i2',Int8Array='i1',Int32Array='<i4')
    best=None
    for base in (o,(o+3)//4*4,(o+7)//8*8,(o+15)//16*16):
        try: arr={a['name']:np.frombuffer(b,T[a['type']],a['length'],base+a['offset']) for a in h['arrays']}; end=max(base+a['offset']+a['length']*np.dtype(T[a['type']]).itemsize for a in h['arrays'])
        except ValueError: continue
        if end==len(b) or best is None: best=(h['meta'],arr)
    return best
