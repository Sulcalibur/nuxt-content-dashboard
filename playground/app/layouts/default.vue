<template>
  <div class="layout">
    <header class="header">
      <NuxtLink to="/" class="brand">Example Site</NuxtLink>
      <NuxtLink to="/admin" class="admin">Admin</NuxtLink>
    </header>
    <main class="main">
      <slot />
    </main>
  </div>
</template>
