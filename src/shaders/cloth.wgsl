struct SimParams {
    dt: f32,
    totalTime: f32,
    segments: u32,
    size: f32,
};

@group(0) @binding(0) var<storage, read> particles : array<vec4<f32>>;
@group(0) @binding(1) var<uniform> simParams : SimParams;
@group(0) @binding(2) var<storage, read> indices : array<u32>;

struct CameraUniforms {
    view: mat4x4<f32>,
    proj: mat4x4<f32>,
};

@group(0) @binding(3) var<uniform> camera : CameraUniforms;

fn getParticlePosition(id: u32) -> vec3<f32> {
    let base = id * 2u;
    return particles[base].xyz;
}

fn getParticleUV(id: u32) -> vec2<f32> {
    let base = id * 2u;
    return vec2<f32>(particles[base].w, particles[base + 1u].x);
}

fn getParticleNormal(id: u32) -> vec3<f32> {
    let base = id * 2u;
    return vec3<f32>(particles[base + 1u].y, particles[base + 1u].z, particles[base + 1u].w);
}

// === 1. COMPUTE ШЕЙДЕР (Симуляция волн) ===
// Пока рендерим из CPU-обновленного буфера, а не из GPU-вычисления.
// Это позволяет использовать WebGPU для графического пути без полного рефакторинга симуляции.
@compute @workgroup_size(64)
fn computeMain(@builtin(global_invocation_id) global_id : vec3<u32>) {
    // WebGPU-симуляция может быть подключена позже.
}

// === 2. VERTEX & FRAGMENT ШЕЙДЕРЫ (Визуализация) ===
struct VertexOutput {
    @builtin(position) position : vec4<f32>,
    @location(0) uv : vec2<f32>,
    @location(1) normal : vec3<f32>,
}

@vertex
fn vsMain(@builtin(vertex_index) vertexIndex : u32) -> VertexOutput {
    let particleId = indices[vertexIndex];
    var output : VertexOutput;
    let worldPos = getParticlePosition(particleId);
    let bias = simParams.size * 1e-6;
    let worldPosition = vec4<f32>(worldPos + vec3<f32>(bias, 0.0, 0.0), 1.0);
    output.position = camera.proj * camera.view * worldPosition;
    output.uv = getParticleUV(particleId);
    output.normal = normalize(getParticleNormal(particleId));
    return output;
}

@fragment
fn fsMain(input : VertexOutput) -> @location(0) vec4<f32> {
    let lightDir = normalize(vec3<f32>(0.5, 1.0, 0.3));
    let diffuse = max(dot(normalize(input.normal), lightDir), 0.2);
    let baseColor = vec3<f32>(0.55, 0.55, 0.55);
    return vec4<f32>(baseColor * diffuse, 1.0);
}
