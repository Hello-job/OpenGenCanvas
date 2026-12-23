precision highp float;
uniform vec2 resolution;
uniform float time;

vec2 latticeGradient(vec2 cell) {
    vec2 phase = vec2(dot(cell, vec2(2127.1, 81.17)), dot(cell, vec2(1269.5, 283.37)));
    return 2.0 * fract(sin(phase) * 43758.5453) - 1.0;
}

float cornerValue(vec2 cell, vec2 offset, vec2 local) {
    return dot(latticeGradient(cell + offset), local - offset);
}

float rotationNoise(vec2 p) {
    vec2 cell = floor(p), local = fract(p), weight = smoothstep(0.0, 1.0, local);
    float lower = mix(cornerValue(cell, vec2(0,0), local), cornerValue(cell, vec2(1,0), local), weight.x);
    float upper = mix(cornerValue(cell, vec2(0,1), local), cornerValue(cell, vec2(1,1), local), weight.x);
    return mix(lower, upper, weight.y);
}

void main() {
    vec2 uv = gl_FragCoord.xy / resolution;
    float aspect = resolution.x / resolution.y;
    float clock = 1.7 * time;
    vec2 p = (uv - 0.5) / 0.9;
    float angle = radians(180.0 + 175.0 * rotationNoise(vec2(clock * 0.2, 2.0 * p.x * p.y)));
    p.y /= aspect;
    p = vec2(dot(p, vec2(cos(angle), -sin(angle))), dot(p, vec2(sin(angle), cos(angle))));
    p.y *= aspect;
    p.x += sin(5.0 * p.y + 2.0 * clock) * (1.15 / 50.0);
    p.y += sin(7.5 * p.x + 2.0 * clock) * (1.15 / 25.0);

    vec3 cyan = vec3(44, 223, 247) / 255.0;
    vec3 navy = vec3(4, 12, 28) / 255.0;
    vec3 blue = vec3(0, 178, 255) / 255.0;
    float horizontal = smoothstep(-0.27, 0.33, p.x);
    float vertical = 1.0 - smoothstep(-0.27, 0.63, p.y);
    vec3 bands = mix(mix(cyan, navy, horizontal), mix(navy, blue, horizontal), vertical);
    float grain = fract(sin(dot(2.0 * uv, vec2(12.9898, 78.233))) * 43758.5453);
    vec3 contrasted = (bands + 0.1 * (grain - 0.5) - 0.5) * 1.5 + 0.5;
    gl_FragColor = vec4(pow(max(contrasted, 0.0), vec3(1.0 / 1.35)), 1.0);
}
