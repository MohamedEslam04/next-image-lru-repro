import Image from 'next/image';

export default function Page() {
  return (
    <main style={{ padding: 24 }}>
      <h1>next/image LRU cache repro</h1>
      <Image
        src='/logo.png'
        alt='logo'
        width={200}
        height={100}
        priority
        style={{ width: 'auto', height: 'auto' }}
      />
      <Image
        src='/dark-logo.png'
        alt='dark logo'
        width={200}
        height={32}
        priority
        style={{ width: 'auto', height: 'auto' }}
      />
      <Image
        src='/logo.png'
        alt='logo small'
        width={160}
        height={80}
        priority
        style={{ width: 'auto', height: 'auto' }}
      />
      <Image
        src='/dark-logo.png'
        alt='dark logo small'
        width={160}
        height={28}
        priority
        style={{ width: 'auto', height: 'auto' }}
      />
    </main>
  );
}
