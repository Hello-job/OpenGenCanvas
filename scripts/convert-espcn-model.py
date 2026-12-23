"""Convert the pinned OpenCV GSoC ESPCN_x2.pb to FFmpeg 5.1 native DNN format.

Offline build tool. Requires numpy and tensorboard. Usage:
  python3 scripts/convert-espcn-model.py ESPCN_x2.pb espcn-x2-v1.model
The source URL, model hash and license are in public/video-models/ESPCN-NOTICE.txt.
"""

import hashlib
import struct
import sys
from pathlib import Path

import numpy as np
from tensorboard.compat.proto.graph_pb2 import GraphDef


def integers(*values):
    return struct.pack(f'<{len(values)}i', *values)


def convert(source):
    if hashlib.sha256(source).hexdigest() != '59f77351e1d7c0057bf6fe088b4a8a07e42c468c8c8aebb674a6b4ea1823221d':
        raise ValueError('Expected the pinned TF-ESPCN x2 graph')
    graph = GraphDef()
    graph.ParseFromString(source)
    tensors = {node.name: node.attr['value'].tensor for node in graph.node if node.op == 'Const'}
    data = bytearray(b'FFMPEGDNNNATIVE' + integers(1, 23))

    for index in range(1, 4):
        weights = tensors[f'f{index}']
        dims = [d.size for d in weights.tensor_shape.dim]
        # TensorFlow stores HWIO kernels and the native backend expects OHWI.
        kernels = np.frombuffer(weights.tensor_content, dtype='<f4').reshape(dims).transpose(3, 0, 1, 2)
        activation = 0 if index < 3 else 1  # ReLU, ReLU, tanh (commutes with pixel shuffle).
        data += integers(1, 1, 1, activation, dims[2], dims[3], dims[0], 1)
        data += kernels.tobytes() + tensors[f'b{index}'].tensor_content
        data += integers(index - 1, index)

    data += integers(2, 2, 3, 4)  # DepthToSpace(block_size=2), from operand 3 to 4.
    operands = [('x', 1, 1), ('conv1', 3, 64), ('conv2', 3, 32), ('conv3', 3, 4), ('y', 2, 1)]
    for index, (name, role, channels) in enumerate(operands):
        data += integers(index, len(name)) + name.encode('ascii')
        data += integers(role, 1, 1, -1, -1, channels)
    return data + integers(4, len(operands))


if __name__ == '__main__':
    Path(sys.argv[2]).write_bytes(convert(Path(sys.argv[1]).read_bytes()))
