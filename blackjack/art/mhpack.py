import json,struct,gzip,numpy as np
A='/tmp/claude-0/s/763169592980/scratchpad/a3/ara3d-data-1.4.0/package/assets/'
D={'Uint32Array':'<u4','Uint16Array':'<u2','Uint8Array':'u1','Float32Array':'<f4','Int16Array':'<i2','Int32Array':'<i4','Int8Array':'i1'}
def rd(f):
    b=gzip.open(A+f).read(); n=struct.unpack('<I',b[4:8])[0]; h=json.loads(b[8:8+n]); base=(8+n+3)//4*4
    return h['meta'],{a['name']:np.frombuffer(b,D[a['type']],a['length'],base+a['offset']) for a in h['arrays']},h
