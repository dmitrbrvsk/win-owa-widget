import { describe, expect, it } from 'vitest';

import { htmlToText } from '../src/main/owa/html-text';

describe('invitation HTML to plain text', () => {
    it('keeps link and block offsets after letters that expand in lowercase', () => {
        // Arrange
        const html = 'İ<SCRIPT>hidden</SCRIPT><a href="https://ex.com">Join</a> now';

        // Act
        const text = htmlToText(html);

        // Assert
        expect(text).toBe('İJoin (https://ex.com) now');
    });

    it('keeps visible text after hidden blocks and ignores markup in comments', () => {
        // Arrange
        const html =
            '<head>title</head ><header>Plan</header><!-- <script> --><style>x</style ><br>Done';

        // Act
        const text = htmlToText(html);

        // Assert
        expect(text).toBe('Plan\nDone');
    });

    it('reads link labels as text even with quoted angle brackets and nested formatting', () => {
        // Arrange
        const html = '<a title="a > b" href="https://ex.com"><b>A &amp; B</b></a>';

        // Act
        const text = htmlToText(html);

        // Assert
        expect(text).toBe('A & B (https://ex.com)');
    });

    it.each([
        ['<a href="https://ex.com"></a>', 'https://ex.com'],
        ['<a href="https://ex.com">https://ex.com</a>', 'https://ex.com'],
        ['<a href="mailto:u@example.com">Contact</a>', 'Contact'],
        ['<a title=\' href="https://example.com"\'>Contact</a>', 'Contact'],
        ['<a href="https://ex.com">Join', 'Join'],
        ['<li>One</li><li>Two</li>', '• One\n• Two'],
        ['<tr><th>A</th><td>B</td></tr>', 'A\tB'],
        ['2 < 3 &amp; 4 &gt; 1', '2 < 3 & 4 > 1'],
        ['Before<script>hidden', 'Before'],
        ['Before<!-- hidden', 'Before'],
        ["<a href='https://ex.com'>Join</a>", 'Join (https://ex.com)'],
        ['<link rel="icon">Plan', 'Plan'],
    ])('extracts readable text from %s', (html, expected) => {
        // Act
        const text = htmlToText(html);

        // Assert
        expect(text).toBe(expected);
    });
});
