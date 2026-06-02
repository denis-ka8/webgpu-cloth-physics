import { PbdClothModel } from './core/pbdClothModel'
import { initWebGPUCloth } from './geometry/cloth.js'
import { CameraModel } from './camera/cameraModel.js'
import { CameraController } from './camera/cameraController.js'

class Scene {
    constructor(canvas) {
        this.canvas = canvas
        this.clothPhysics = new PbdClothModel(true)

        this._isRunning = false
        this._loop = this._loop.bind(this)

        this._lastTime = 0.0
        this._deltaTime = 0.0

        this._webgpuCloth = null
        this._webgpuSimParams = new Float32Array(4)
        this._webgpuCameraParams = new Float32Array(32)

        this.initCamera()

        this.initGPUCloth().catch((error) => {
            console.warn('WebGPU cloth init failed:', error)
        })

        // UI: gravity toggle (fixed top-right)
        const gravityContainer = document.createElement('div')
        gravityContainer.style.position = 'fixed'
        gravityContainer.style.top = '8px'
        gravityContainer.style.right = '8px'
        gravityContainer.style.zIndex = '2000'
        gravityContainer.style.background = 'rgba(0,0,0,0.5)'
        gravityContainer.style.color = '#fff'
        gravityContainer.style.padding = '6px 8px'
        gravityContainer.style.borderRadius = '6px'
        gravityContainer.style.fontFamily = 'sans-serif'

        const gravityCheckbox = document.createElement('input')
        gravityCheckbox.type = 'checkbox'
        gravityCheckbox.checked = true
        gravityCheckbox.id = 'wgpu-gravity-checkbox'

        const gravityLabel = document.createElement('label')
        gravityLabel.htmlFor = gravityCheckbox.id
        gravityLabel.style.marginLeft = '6px'
        gravityLabel.textContent = 'Gravity'

        gravityContainer.appendChild(gravityCheckbox)
        gravityContainer.appendChild(gravityLabel)
        document.body.appendChild(gravityContainer)

        this._gravityCheckbox = gravityCheckbox
        this._gravityUIContainer = gravityContainer

        this._onGravityToggle = (e) => {
            if (this.clothPhysics && typeof this.clothPhysics.toggleGravity === 'function') {
                this.clothPhysics.toggleGravity(e.target.checked)
            }
        }

        gravityCheckbox.addEventListener('change', this._onGravityToggle)
        // ensure initial state
        if (this.clothPhysics && typeof this.clothPhysics.toggleGravity === 'function') {
            this.clothPhysics.toggleGravity(gravityCheckbox.checked)
        }

        this._resizeObserver = new ResizeObserver(() => {
            const dpr = 1
            const targetWidth = Math.round(this.canvas.clientWidth * dpr)
            const targetHeight = Math.round(this.canvas.clientHeight * dpr)

            this.triggerResize(targetWidth, targetHeight)

            if (this.activeCameraNode != null) {
                const cameraModel = this.activeCameraNode.getCameraModel()
                cameraModel.updateProjection(targetWidth / targetHeight)
            }
        })

        this._resizeObserver.observe(this.canvas, { box: 'content-box' })
    }

    start() {
        if (this._isRunning) return
        this._isRunning = true
        this._lastTime = performance.now() // Стартовая точка отсчета [2]
        requestAnimationFrame(this._loop)
    }

    stop() {
        this._isRunning = false
    }

    async initGPUCloth() {
        this._webgpuCloth = await initWebGPUCloth(this.canvas, this.clothPhysics)
        return this._webgpuCloth
    }

    initCamera() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const aspect = (window.innerWidth * dpr) / (window.innerHeight * dpr)

        const cameraModel = new CameraModel(0.4, -0.5, 5.0)
        this.editorCameraController = new CameraController(this.canvas, cameraModel)

        cameraModel.updateProjection(aspect)
        cameraModel.updateView()

        this._activeCameraModel = cameraModel
    }

    triggerResize(physicalWidth, physicalHeight) {
        this._displayWidth = physicalWidth
        this._displayHeight = physicalHeight
        this._isSizeDirty = true

        if (this._webgpuCloth) {
            const webgpuCanvas = this._webgpuCloth.canvas
            if (webgpuCanvas) {
                webgpuCanvas.width = physicalWidth
                webgpuCanvas.height = physicalHeight
                this._webgpuCloth.context.configure({
                    device: this._webgpuCloth.device,
                    format: this._webgpuCloth.canvasFormat,
                    alphaMode: 'opaque',
                })
                this._webgpuCloth.depthTexture = this._webgpuCloth.device.createTexture({
                    size: [physicalWidth, physicalHeight, 1],
                    format: 'depth24plus',
                    usage: GPUTextureUsage.RENDER_ATTACHMENT,
                })
            }
        }
    }

    _updateWebGPUCloth(timestamp) {
        const gpu = this._webgpuCloth
        if (!gpu) return

        const device = gpu.device
        this._webgpuSimParams[0] = this._deltaTime
        this._webgpuSimParams[1] = timestamp * 0.001
        this._webgpuSimParams[2] = gpu.segments || this.clothPhysics.segments
        this._webgpuSimParams[3] = gpu.size || this.clothPhysics.size || 1.0

        device.queue.writeBuffer(gpu.simParamsBuffer, 0, this._webgpuSimParams)
        device.queue.writeBuffer(gpu.particleBuffer, 0, this.clothPhysics.interleavedBuffer)

        const cameraParams = this._webgpuCameraParams
        if (this._activeCameraModel) {
            cameraParams.set(this._activeCameraModel.viewMatrix, 0)
            cameraParams.set(this._activeCameraModel.projMatrix, 16)
        } else {
            cameraParams.set(
                [
                    1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0,
                    0, 1,
                ],
                0,
            )
        }
        device.queue.writeBuffer(gpu.cameraBuffer, 0, cameraParams)

        const commandEncoder = device.createCommandEncoder()
        const view = gpu.context.getCurrentTexture().createView()

        const passEncoder = commandEncoder.beginRenderPass({
            colorAttachments: [
                {
                    view: view,
                    clearValue: { r: 0.2, g: 0.2, b: 0.2, a: 1.0 },
                    loadOp: 'clear',
                    storeOp: 'store',
                },
            ],
            depthStencilAttachment: {
                view: gpu.depthTexture.createView(),
                depthClearValue: 1.0,
                depthLoadOp: 'clear',
                depthStoreOp: 'store',
            },
        })

        passEncoder.setPipeline(gpu.renderPipeline)
        passEncoder.setBindGroup(0, gpu.bindGroup)
        passEncoder.draw(gpu.indexCount)
        passEncoder.end()

        device.queue.submit([commandEncoder.finish()])
    }

    _loop(timestamp) {
        if (!this._isRunning) return

        this._deltaTime = (timestamp - this._lastTime) * 0.001 // Переводим в секунды
        this._lastTime = timestamp

        if (this._deltaTime > 0.1) this._deltaTime = 0.1

        if (this.clothPhysics) {
            this.clothPhysics.update(this._deltaTime / 1.5, (timestamp * 0.001) / 1.5)

            if (this._webgpuCloth) {
                this._updateWebGPUCloth(timestamp)
            }
        }

        const cam = this._activeCameraModel
        if (cam === null) {
            this._update(this._deltaTime)
            requestAnimationFrame(this._loop)
            return
        }

        cam.updateView()

        // this._renderer.render(this._model, this._view, this._materialModel, cam.viewMatrix, cam.projMatrix)

        requestAnimationFrame(this._loop)
    }
}

export function webgpuInit() {
    document.body.style.margin = 0
    document.body.style.overflow = 'hidden'
    const app = document.getElementById('app')
    app.innerHTML = ''
    app.className = 'launcher-root'

    const canvas = document.createElement('canvas')
    canvas.width = window.innerWidth
    canvas.height = window.innerHeight
    app.appendChild(canvas)

    const scene = new Scene(canvas)
    scene.start()
    return scene
}

document.addEventListener('DOMContentLoaded', () => {
    webgpuInit()
})
