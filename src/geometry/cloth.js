import wgslSource from '../shaders/cloth.wgsl'

export async function initWebGPUCloth(canvas, clothPhysicsModel) {
    if (!navigator.gpu) {
        console.warn('WebGPU не поддерживается в этом браузере.')
        return null
    }

    const adapter = await navigator.gpu.requestAdapter()
    if (!adapter) {
        console.warn('Не удалось получить адаптер WebGPU.')
        return null
    }

    const device = await adapter.requestDevice()
    const context = canvas.getContext('webgpu')
    if (!context) {
        console.warn('Не удалось инициализировать WebGPU-контекст.')
        return null
    }

    const canvasFormat = navigator.gpu.getPreferredCanvasFormat()
    context.configure({ device, format: canvasFormat, alphaMode: 'opaque' })

    const depthTexture = device.createTexture({
        size: [canvas.width || 1, canvas.height || 1, 1],
        format: 'depth24plus',
        usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })

    const particleBuffer = device.createBuffer({
        size: clothPhysicsModel.interleavedBuffer.byteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    })

    const simParamsBuffer = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })

    const cameraBuffer = device.createBuffer({
        size: 128,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })

    const indicesBuffer = device.createBuffer({
        size: clothPhysicsModel.indexCount * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
        mappedAtCreation: true,
    })
    new Uint32Array(indicesBuffer.getMappedRange()).set(
        Array.from(clothPhysicsModel.indices, (value) => value),
    )
    indicesBuffer.unmap()

    const shaderModule = device.createShaderModule({ code: wgslSource })

    const renderPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: {
            module: shaderModule,
            entryPoint: 'vsMain',
        },
        fragment: {
            module: shaderModule,
            entryPoint: 'fsMain',
            targets: [{ format: canvasFormat }],
        },
        primitive: {
            topology: 'triangle-list',
            cullMode: 'back',
        },
        depthStencil: {
            format: 'depth24plus',
            depthWriteEnabled: true,
            depthCompare: 'less',
        },
    })

    const bindGroup = device.createBindGroup({
        layout: renderPipeline.getBindGroupLayout(0),
        entries: [
            { binding: 0, resource: { buffer: particleBuffer } },
            { binding: 1, resource: { buffer: simParamsBuffer } },
            { binding: 2, resource: { buffer: indicesBuffer } },
            { binding: 3, resource: { buffer: cameraBuffer } },
        ],
    })

    return {
        device,
        context,
        canvas,
        canvasFormat,
        depthTexture,
        particleBuffer,
        simParamsBuffer,
        cameraBuffer,
        indicesBuffer,
        renderPipeline,
        bindGroup,
        vertexCount: clothPhysicsModel.vertexCount,
        indexCount: clothPhysicsModel.indexCount,
        segments: clothPhysicsModel.segments,
        size: clothPhysicsModel.size,
    }
}
