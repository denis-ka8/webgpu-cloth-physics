import { mat4_perspective, mat4_lookAt } from '../math/mat4.js'
import { VEC3_UP } from '../math/constants.js'

/**
 * @class CameraModel
 * @description Хранит геометрическое состояние Orbit-камеры и кэш матриц на CPU.
 * Оптимизация: Zero GC. Вся память упакована в единый Float32Array.
 */
export class CameraModel {
    constructor(pitch = 0.4, yaw = -0.5, radius = 25.0) {
        // Сферические координаты Orbit-камеры (дефолты приближены к Blender)
        this.pitch = pitch // Угол наклона вверх/вниз (в радианах)
        this.yaw = yaw // Угол поворота влево/вправо (в радианах)
        this.radius = radius // Дистанция до центра фокуса (Зум)

        // --- ЕДИНЫЙ ПУЛ ПАМЯТИ КАМЕРЫ (38 элементов = 152 байта) ---
        // Индексы 0..15:   Матрица Вида (View Matrix)
        // Индексы 16..31:  Матрица Проекции (Projection Matrix)
        // Индексы 32..34:  Позиция камеры в пространстве (Eye Vector)
        // Индексы 35..37:  Точка фокуса (Target Vector)
        this.data = new Float32Array(38)

        // Константы смещений внутри единого пула данных для удобства API
        this.viewOffset = 0
        this.projOffset = 16
        this.eyeOffset = 32
        this.targetOffset = 35

        // Инициализируем точку фокуса в начало координат (0, 0, 0)
        this.data[this.targetOffset] = 0.0 // Target X
        this.data[this.targetOffset + 1] = 0.0 // Target Y
        this.data[this.targetOffset + 2] = 0.0 // Target Z

        // Публичные ссылки-представления (Subarrays) для чтения в рендерере/UI.
        // На уровне V8 они создают легкие ссылки, не копируя сырые бинарные данные.
        this.viewMatrix = this.data.subarray(0, 16)
        this.projMatrix = this.data.subarray(16, 32)
    }

    /**
     * Пересчитывает матрицу проекции.
     * Вызывается только при ресайзе холста WindowManager-ом / SceneManager-ом.
     * @param {number} aspect - Соотношение сторон вьюпорта (width / height)
     */
    updateProjection(aspect) {
        mat4_perspective(
            this.data,
            this.projOffset,
            Math.PI / 4, // FOV 45 градусов
            aspect,
            0.1,
            500.0,
        )
    }

    /**
     * Пересчитывает матрицу вида на основе текущих сферических координат.
     * Вызывается каждый раз, когда контроллер мыши/скролла меняет pitch, yaw или radius.
     */
    updateView() {
        const d = this.data
        const tOff = this.targetOffset
        const eOff = this.eyeOffset

        // Вычисляем косинус и синус pitch один раз для оптимизации
        const cosPitch = Math.cos(this.pitch)

        // Переводим сферические углы в декартовы 3D-координаты положения камеры (Eye).
        // Записываем координаты сразу в отведенный сектор единого массива.
        d[eOff] = d[tOff] + this.radius * cosPitch * Math.sin(this.yaw) // Eye X
        d[eOff + 1] = d[tOff + 1] + this.radius * Math.sin(this.pitch) // Eye Y
        d[eOff + 2] = d[tOff + 2] + this.radius * cosPitch * Math.cos(this.yaw) // Eye Z

        // Пересчитываем Column-Major матрицу вида без генерации мусора
        mat4_lookAt(
            d, // Целевой плоский массив для записи матрицы
            this.viewOffset, // Смещение начала записи матрицы вида (0)
            d, // Массив вектора положения камеры (Eye)
            eOff, // Смещение вектора Eye (32)
            d, // Массив вектора точки фокуса (Target)
            tOff, // Смещение вектора Target (35)
            VEC3_UP, // Глобальный неизменяемый вектор направления "Вверх"
            0, // Смещение вектора "Вверх" (всегда 0)
        )
    }
}
