/** Map *.js specifiers to sibling *.ts sources when the JS file is absent (tests). */
export async function resolve(specifier, context, nextResolve) {
  const relative =
    specifier.startsWith('.') ||
    specifier.startsWith('/') ||
    specifier.startsWith('file:');
  if (relative && specifier.endsWith('.js')) {
    try {
      return await nextResolve(specifier, context);
    } catch {
      return await nextResolve(specifier.slice(0, -3) + '.ts', context);
    }
  }
  return nextResolve(specifier, context);
}