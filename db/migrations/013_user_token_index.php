<?php

return static function (PDO $pdo, Schema $schema): void {
    $schema->applyIndexes([
        ['user', 'idx_user_token', '`token`(100)'],
    ]);
};
