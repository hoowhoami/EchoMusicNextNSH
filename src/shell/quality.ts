export const levels = [
  ['standard', '标准', 'SD', '#64748B', '标准品质'],
  ['higher', '高品质', 'HQ', '#8B5CF6', 'HQ 高品质'],
  ['flac', '无损', 'SQ', '#2563EB', 'SQ 无损品质'],
  ['hi_res', 'Hi-Res', 'HR', '#F59E0B', 'Hi-Res 品质'],
  ['viper_tape', '蝰蛇母带', '母带', '#BC7632', '蝰蛇母带'],
  ['viper_clear', '蝰蛇超清', '超清', '#197795', '蝰蛇超清'],
  ['viper_atmos', '蝰蛇全景声', '全景', '#8462B8', '蝰蛇全景声'],
]
export const availableLevels = (viper: boolean) => (viper ? levels : levels.slice(0, 4))
export const resolutions = [1080, 720, 540, 432, 270]
