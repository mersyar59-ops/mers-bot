<?php

return [
    'create' => <<<SQL
        id INT(6) UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        Tracking VARCHAR(100) NOT NULL,
        idsupport VARCHAR(100) NOT NULL,
        iduser VARCHAR(100) NOT NULL,
        name_departman VARCHAR(600) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        text TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        result TEXT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        thread_id VARCHAR(64) NOT NULL DEFAULT '',
        answer_time VARCHAR(200) NULL DEFAULT NULL,
        seen_by_user TINYINT(1) NOT NULL DEFAULT 1,
        media_type VARCHAR(20) NOT NULL DEFAULT '',
        media_mime VARCHAR(100) NOT NULL DEFAULT '',
        media_data MEDIUMBLOB NULL,
        rating TINYINT UNSIGNED NULL DEFAULT NULL,
        rating_comment VARCHAR(1000) NULL DEFAULT NULL,
        closed_at VARCHAR(200) NULL DEFAULT NULL,
        time VARCHAR(200) NOT NULL,
        status ENUM('Answered','Pending','Unseen','Customerresponse','close') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL
        SQL,
    'columns' => [
        ['result', '0', 'TEXT'],
        ['thread_id', '', "VARCHAR(64) NOT NULL DEFAULT ''"],
        ['answer_time', null, 'VARCHAR(200) NULL DEFAULT NULL'],
        ['seen_by_user', null, 'TINYINT(1) NOT NULL DEFAULT 1'],
        ['media_type', '', "VARCHAR(20) NOT NULL DEFAULT ''"],
        ['media_mime', '', "VARCHAR(100) NOT NULL DEFAULT ''"],
        ['media_data', null, 'MEDIUMBLOB NULL'],
        ['rating', null, 'TINYINT UNSIGNED NULL DEFAULT NULL'],
        ['rating_comment', null, 'VARCHAR(1000) NULL DEFAULT NULL'],
        ['closed_at', null, 'VARCHAR(200) NULL DEFAULT NULL'],
    ],
];
