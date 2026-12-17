export default defineAppConfig({
  ui: {
    prose: {
      img: {
        variants: {
          // Keep natural image dimensions instead of stretching small images to
          // 100% width (which upscales and pixelates logos/icons). Large images
          // still scale down cleanly via max-w-full.
          width: {
            false: 'w-auto max-w-full',
          },
        },
      },
    },
  },
})
