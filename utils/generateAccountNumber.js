const Account = require('../models/Account');

const VELOCIFI_PREFIX = '1411';

const generateAccountNumber = async () => {
    let accountNumber;
    let exists = true;

    while (exists) {
        const randomDigits = Math.floor(
            Math.pow(10, 5) +
            Math.random() * (Math.pow(10, 6) - Math.pow(10, 5) - 1)
        )
        .toString()
        .slice(0, 6);

        accountNumber = `${VELOCIFI_PREFIX}${randomDigits}`;

        const existingAccount = await Account.findOne({ accountNumber });
        exists = !!existingAccount;
    }

    return accountNumber;
};

module.exports = generateAccountNumber;
