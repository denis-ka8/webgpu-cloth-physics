/**
 * @class CameraController
 * @description Пассивный DOM-слушатель мыши и скролла.
 * Накапливает дельты ввода и выставляет dirty-флаг для обработки в SceneManager.
 * Оптимизация: Zero-allocation в рантайме ввода, Pointer Lock (стиль Blender).
 */
export class CameraController {
    /**
     * @param {HTMLCanvasElement} canvas - Холст для отслеживания событий ввода
     * @param {CameraModel} cameraModel - Управляемая модель камеры
     */
    constructor(canvas, cameraModel) {
        // debugger
        this._canvas = canvas
        this._model = cameraModel

        // Состояние манипуляций
        this._isOrbiting = false // Вращение (ЛКМ или Колесико)
        this._isPanning = false // Панорамирование (Shift + Клик)

        // Флаг изменений. Сигнализирует SceneManager-у о необходимости вызвать updateView()
        this.isDirty = false

        // Привязываем контекст один раз, чтобы корректно удалить слушатели при destroy()
        this._onMouseDown = this._onMouseDown.bind(this)
        this._onMouseUp = this._onMouseUp.bind(this)
        this._onMouseMove = this._onMouseMove.bind(this)
        this._onWheel = this._onWheel.bind(this)
        this._onPointerLockChange = this._onPointerLockChange.bind(this)

        this._initListeners()
    }

    _initListeners() {
        this._canvas.addEventListener('mousedown', this._onMouseDown)
        window.addEventListener('mouseup', this._onMouseUp)
        window.addEventListener('mousemove', this._onMouseMove)
        this._canvas.addEventListener('wheel', this._onWheel, { passive: true })
        document.addEventListener('pointerlockchange', this._onPointerLockChange)
    }

    _onMouseDown(e) {
        // e.button === 0 (ЛКМ), e.button === 1 (Колесико мыши как в Blender)
        const isOrbitIntent = e.button === 0 || e.button === 1

        if (isOrbitIntent) {
            // Если зажат Shift — включаем панорамирование (сдвиг target)
            if (e.shiftKey) {
                this._isPanning = true
            } else {
                this._isOrbiting = true
            }
            // Активируем нативный Pointer Lock (прячет курсор, дает бесконечное вращение)
            this._canvas.requestPointerLock()
        }
    }

    _onMouseUp() {
        if (this._isOrbiting || this._isPanning) {
            this._isOrbiting = false
            this._isPanning = false
            document.exitPointerLock()
        }
    }

    _onMouseMove(e) {
        // Работаем строго тогда, когда курсор залочен и идет манипуляция
        if (document.pointerLockElement !== this._canvas) return

        // Нативные дельты перемещения мыши в пикселях (доступны благодаря Pointer Lock)
        const dx = e.movementX
        const dy = e.movementY

        if (this._isOrbiting) {
            // Накапливаем изменения углов напрямую в примитивах модели
            this._model.yaw -= dx * 0.003
            // Жесткий лимит pitch, чтобы не инвертировать камеру в зените
            this._model.pitch = Math.max(0.05, Math.min(1.5, this._model.pitch + dy * 0.003))
            this.isDirty = true // Выставляем флаг: модель изменилась!
        } else if (this._isPanning) {
            const d = this._model.data
            const tOff = this._model.targetOffset

            // Простейший линейный сдвиг фокуса (target) вдоль плоскости экрана.
            // Множитель зависит от текущего зума (radius), чтобы сдвиг ощущался адекватно дистанции.
            const factor = this._model.radius * 0.0005

            // Двигаем target в зависимости от текущего угла поворота yaw
            d[tOff] += (dx * Math.cos(this._model.yaw) - dy * Math.sin(this._model.yaw)) * factor // Target X
            d[tOff + 2] += (dx * Math.sin(this._model.yaw) + dy * Math.cos(this._model.yaw)) * factor // Target Z
            this.isDirty = true
        }
    }

    _onWheel(e) {
        // Плавный зум (изменение радиуса сферических координат)
        // Масштабируем шаг дельты, чтобы зум замедлялся при приближении к объекту
        const zoomStep = this._model.radius * 0.05
        const direction = e.deltaY > 0 ? 1 : -1

        this._model.radius = Math.max(2.0, Math.min(200.0, this._model.radius + direction * zoomStep))
        this.isDirty = true
    }

    _onPointerLockChange() {
        // Защитный механизм: если пользователь нажал Esc и сбросил лок, выключаем drag-режимы
        if (document.pointerLockElement !== this._canvas) {
            this._isOrbiting = false
            this._isPanning = false
        }
    }

    /**
     * Метод полной очистки памяти и глобальных подписок.
     * Предотвращает Memory Leaks при уничтожении окон/компонентов UI.
     */
    destroy() {
        this._canvas.removeEventListener('mousedown', this._onMouseDown)
        window.removeEventListener('mouseup', this._onMouseUp)
        window.removeEventListener('mousemove', this._onMouseMove)
        this._canvas.removeEventListener('wheel', this._onWheel)
        document.removeEventListener('pointerlockchange', this._onPointerLockChange)

        if (document.pointerLockElement === this._canvas) {
            document.exitPointerLock()
        }
    }
}
